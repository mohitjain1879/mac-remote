#!/usr/bin/env python3
"""Mac Remote helper: lets the Mac Remote phone app change this Mac's volume and built-in screen brightness.

Runs a small server on your Wi-Fi (port 8765). Every request must carry the 4-digit pairing code.
Uses only what ships with macOS; nothing else to install.
"""
import ctypes
import json
import os
import re
import secrets
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("MAC_REMOTE_PORT", "8765"))
HOME = os.path.join(os.path.expanduser("~"), ".mac-remote")
CODE_FILE = os.path.join(HOME, "code")
VOLUME_STEP = 6  # percent per tap, about one press of the Mac's own volume key
BRIGHTNESS_STEP = 1 / 16  # one press of the Mac's own brightness key
MAX_BAD_CODES = 5
LOCKOUT_SECONDS = 300

lock = threading.Lock()
bad_codes = {}  # ip -> (count, locked_until)


def pairing_code():
    os.makedirs(HOME, exist_ok=True)
    if os.path.exists(CODE_FILE):
        with open(CODE_FILE) as f:
            code = f.read().strip()
        if re.fullmatch(r"\d{4}", code):
            return code
    code = f"{secrets.randbelow(10000):04d}"
    with open(CODE_FILE, "w") as f:
        f.write(code)
    os.chmod(CODE_FILE, 0o600)
    return code


def osascript(script):
    result = subprocess.run(["osascript", "-e", script], capture_output=True, text=True, timeout=5)
    return result.stdout.strip()


def computer_name():
    try:
        out = subprocess.run(["scutil", "--get", "ComputerName"], capture_output=True, text=True, timeout=5)
        return out.stdout.strip() or "Mac"
    except Exception:
        return "Mac"


# ---- volume -------------------------------------------------------------

def read_volume():
    """Returns (volume 0-100 or None, muted)."""
    text = osascript("get volume settings")
    level = re.search(r"output volume:(\d+)", text)
    muted = re.search(r"output muted:(true|false)", text)
    return (int(level.group(1)) if level else None, bool(muted and muted.group(1) == "true"))


def step_volume(direction):
    volume, muted = read_volume()
    if volume is None:
        return
    target = max(0, min(100, volume + direction * VOLUME_STEP))
    osascript(f"set volume output volume {target}")
    if muted and direction > 0:
        osascript("set volume output muted false")


def toggle_mute():
    _, muted = read_volume()
    osascript(f"set volume output muted {'false' if muted else 'true'}")


# ---- brightness (built-in screen) --------------------------------------

class Brightness:
    """Reads and sets the built-in display's brightness; falls back to pressing the brightness keys."""

    def __init__(self):
        self.display = None
        self.services = None
        try:
            graphics = ctypes.CDLL("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics")
            services = ctypes.CDLL("/System/Library/PrivateFrameworks/DisplayServices.framework/DisplayServices")
            ids = (ctypes.c_uint32 * 16)()
            count = ctypes.c_uint32(0)
            graphics.CGGetOnlineDisplayList(16, ids, ctypes.byref(count))
            for i in range(count.value):
                if graphics.CGDisplayIsBuiltin(ids[i]):
                    self.display = ids[i]
                    break
            services.DisplayServicesGetBrightness.argtypes = [ctypes.c_uint32, ctypes.POINTER(ctypes.c_float)]
            services.DisplayServicesSetBrightness.argtypes = [ctypes.c_uint32, ctypes.c_float]
            if self.display is not None:
                self.services = services
        except Exception:
            self.services = None

    def read(self):
        """Brightness 0-100, or None when it cannot be read."""
        if not self.services:
            return None
        value = ctypes.c_float(0)
        if self.services.DisplayServicesGetBrightness(self.display, ctypes.byref(value)) != 0:
            return None
        return round(max(0.0, min(1.0, value.value)) * 100)

    def step(self, direction):
        current = self.read()
        if current is not None:
            target = max(0.0, min(1.0, current / 100 + direction * BRIGHTNESS_STEP))
            if self.services.DisplayServicesSetBrightness(self.display, ctypes.c_float(target)) == 0:
                return
        # Fallback: press the brightness key. Needs Accessibility permission for this helper.
        osascript(f'tell application "System Events" to key code {144 if direction > 0 else 145}')


brightness = Brightness()


def status():
    volume, muted = read_volume()
    return {"name": computer_name(), "volume": volume, "muted": muted, "brightness": brightness.read()}


ACTIONS = {
    "/volume/up": lambda: step_volume(1),
    "/volume/down": lambda: step_volume(-1),
    "/volume/mute": toggle_mute,
    "/brightness/up": lambda: brightness.step(1),
    "/brightness/down": lambda: brightness.step(-1),
}


class Handler(BaseHTTPRequestHandler):
    server_version = "MacRemote/1"

    def log_message(self, *args):
        pass

    def reply(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def allowed(self):
        ip = self.client_address[0]
        now = time.time()
        count, until = bad_codes.get(ip, (0, 0))
        if until > now:
            self.reply(429, {"error": "locked"})
            return False
        given = self.headers.get("X-Pair-Code", "")
        if secrets.compare_digest(given, self.server.code):
            bad_codes.pop(ip, None)
            return True
        count += 1
        bad_codes[ip] = (0, now + LOCKOUT_SECONDS) if count >= MAX_BAD_CODES else (count, 0)
        self.reply(401, {"error": "wrong code"})
        return False

    def do_GET(self):
        if not self.allowed():
            return
        if self.path != "/status":
            return self.reply(404, {"error": "not found"})
        with lock:
            self.reply(200, status())

    def do_POST(self):
        if not self.allowed():
            return
        action = ACTIONS.get(self.path)
        if not action:
            return self.reply(404, {"error": "not found"})
        with lock:
            try:
                action()
            except Exception as error:  # keep serving; the phone shows the unchanged level
                print(f"action {self.path} failed: {error}", file=sys.stderr, flush=True)
            self.reply(200, status())


def main():
    code = pairing_code()
    if "--show-code" in sys.argv:
        print(code)
        return
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    server.code = code
    print(f"Mac Remote helper listening on port {PORT}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
