#!/usr/bin/env python3
"""Mac Remote helper: lets the Mac Remote phone app change this Mac's volume and built-in screen
brightness, switch Bluetooth on and off, press media keys, move and click the cursor, scroll, zoom,
switch desktops, type from the phone, receive files into Desktop/remote-media, wake the screen and unlock it after the phone's fingerprint check.

Runs a small server on your Wi-Fi (port 8765). Every request must carry the 4-digit pairing code.
Uses only what ships with macOS; nothing else to install.
"""
import atexit
import ctypes
import getpass
import hmac
import json
import math
import os
import re
import secrets
import select
import socket
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unicodedata
import urllib.parse
from contextlib import nullcontext, suppress as contextlib_suppress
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


def notify_media_failure(message):
    """Surface a failure on the Mac without changing the phone's response.

    A `display notification` puts a Show button on the message that opens an empty Script Editor
    window, so this uses a short alert that dismisses itself instead."""
    text = " ".join(str(message).splitlines()).replace("\\", "\\\\").replace('"', '\\"')
    script = f'display alert "Mac Remote" message "{text}" giving up after 4'
    try:
        result = subprocess.run(["osascript", "-e", script], capture_output=True, text=True, timeout=8)
        if result.returncode != 0:
            print(f"could not show Mac message: {result.stderr.strip()}", file=sys.stderr, flush=True)
    except Exception as error:
        print(f"could not show Mac message: {error}", file=sys.stderr, flush=True)


def computer_name():
    try:
        out = subprocess.run(["scutil", "--get", "ComputerName"], capture_output=True, text=True, timeout=5)
        return out.stdout.strip() or "Mac"
    except Exception:
        return "Mac"


# ---- local discovery -----------------------------------------------------

class Discovery:
    """One owned Bonjour registration. No child process, private data or extra dependency."""
    SERVICE = b"_macremote._tcp"
    CALLBACK = ctypes.CFUNCTYPE(None, ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int32,
                               ctypes.c_char_p, ctypes.c_char_p, ctypes.c_char_p, ctypes.c_void_p)

    def __init__(self):
        self.ref = ctypes.c_void_p()
        self.lib = None
        self.worker = None
        self.stopped = threading.Event()
        self.child = None
        self.callback = self.CALLBACK(self._registered)

    # Modern macOS keeps the Bonjour functions inside the system library; the old separate file is gone.
    LIBRARIES = ("/usr/lib/libSystem.B.dylib", "/usr/lib/system/libsystem_dnssd.dylib", None,
                 "/usr/lib/libdns_sd.dylib")

    def _library(self):
        problem = None
        for path in self.LIBRARIES:
            try:
                lib = ctypes.CDLL(path)
                if hasattr(lib, "DNSServiceRegister"):
                    return lib
            except Exception as error:
                problem = error
        raise RuntimeError(f"no Bonjour library ({problem})")

    def _tool(self, name, port):
        """Fallback: macOS's own dns-sd tool holds the announcement for as long as it runs."""
        try:
            self.child = subprocess.Popen(["/usr/bin/dns-sd", "-R", name, self.SERVICE.decode(), "local.",
                                           str(port), "v=1"], stdin=subprocess.DEVNULL,
                                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            print("discovery: announcing this Mac to nearby phones (dns-sd tool)", flush=True)
        except Exception as error:
            self.child = None
            print(f"discovery: unavailable ({error}); manual connection still works", flush=True)

    def _registered(self, ref, flags, error, name, kind, domain, context):
        if error:
            print(f"discovery: registration failed ({error}); manual connection still works", flush=True)
            self.stopped.set()
        else:
            print("discovery: announcing this Mac to nearby phones", flush=True)

    def start(self, name, port):
        try:
            self.lib = self._library()
            self.lib.DNSServiceRegister.argtypes = [ctypes.POINTER(ctypes.c_void_p), ctypes.c_uint32,
                ctypes.c_uint32, ctypes.c_char_p, ctypes.c_char_p, ctypes.c_char_p,
                ctypes.c_char_p, ctypes.c_uint16, ctypes.c_uint16, ctypes.c_void_p,
                self.CALLBACK, ctypes.c_void_p]
            self.lib.DNSServiceRegister.restype = ctypes.c_int32
            self.lib.DNSServiceRefSockFD.argtypes = [ctypes.c_void_p]
            self.lib.DNSServiceRefSockFD.restype = ctypes.c_int
            self.lib.DNSServiceProcessResult.argtypes = [ctypes.c_void_p]
            self.lib.DNSServiceProcessResult.restype = ctypes.c_int32
            self.lib.DNSServiceRefDeallocate.argtypes = [ctypes.c_void_p]
            self.lib.DNSServiceRefDeallocate.restype = None
            # DNS-SD names are UTF-8 and limited to 63 bytes. Let Bonjour resolve name collisions.
            label = name.encode("utf-8")[:63].decode("utf-8", "ignore").encode("utf-8") or b"Mac"
            txt = b"\x03v=1"
            error = self.lib.DNSServiceRegister(ctypes.byref(self.ref), 0, 0, label,
                self.SERVICE, b"local.", None, socket.htons(port), len(txt), txt,
                self.callback, None)
            if error or not self.ref.value:
                raise RuntimeError(f"registration {error}")
            fd = self.lib.DNSServiceRefSockFD(self.ref)
            if fd < 0:
                raise RuntimeError("no discovery socket")
            self.worker = threading.Thread(target=self._run, args=(fd,), daemon=True)
            self.worker.start()
        except Exception as error:
            print(f"discovery: built-in announcement failed ({error}); trying the dns-sd tool", flush=True)
            self.close()
            self._tool(label.decode("utf-8") if "label" in locals() else (name[:63] or "Mac"), port)

    def _run(self, fd):
        try:
            while not self.stopped.is_set():
                ready, _, _ = select.select([fd], [], [], 0.5)
                if ready and self.lib.DNSServiceProcessResult(self.ref):
                    raise RuntimeError("Bonjour connection ended")
        except Exception as error:
            print(f"discovery: stopped ({error}); manual connection still works", flush=True)
        finally:
            self.stopped.set()
            self._release()

    def _release(self):
        if self.lib and self.ref.value:
            self.lib.DNSServiceRefDeallocate(self.ref)
            self.ref = ctypes.c_void_p()

    def close(self):
        self.stopped.set()
        if self.worker:
            self.worker.join()
            self.worker = None
        self._release()
        if self.child:
            child, self.child = self.child, None
            with contextlib_suppress(Exception):
                child.terminate()
                child.wait(timeout=2)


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


# ---- media keys (left arrow, space, right arrow) ------------------------

MEDIA_KEYS = {"rewind": 123, "playpause": 49, "forward": 124}  # left arrow, space, right arrow
ZOOM_KEYS = {"zoomin": 24, "zoomout": 27}  # Cmd with = and -, the usual zoom shortcuts
BACKSPACE_KEY, RETURN_KEY, TAB_KEY = 51, 36, 48
COMMAND = 0x100000  # kCGEventFlagMaskCommand
CONTROL = 0x40000  # kCGEventFlagMaskControl
ARROW = 0x800000 | 0x200000  # the Fn and keypad flags a real arrow key press carries
# Three-finger swipes press the Mac's own Mission Control shortcuts: Ctrl with an arrow key.
# As on the Mac's trackpad, swiping left shows the desktop on the right.
SWIPE_KEYS = {"swipeup": 126, "swipeleft": 124, "swiperight": 123}
MAX_TYPED = 512
MAX_BACKSPACES = 256


class Keys:
    """Presses a keyboard key, as if typed on the Mac. macOS only lets this through once the helper
    is switched on under Privacy & Security > Accessibility."""

    def __init__(self):
        self.app = None
        self.cf = None
        self.asked = False
        try:
            app = ctypes.CDLL("/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices")
            cf = ctypes.CDLL("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
            app.CGEventCreateKeyboardEvent.restype = ctypes.c_void_p
            app.CGEventCreateKeyboardEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint16, ctypes.c_bool]
            app.CGEventPost.argtypes = [ctypes.c_uint32, ctypes.c_void_p]
            app.CGEventSetFlags.argtypes = [ctypes.c_void_p, ctypes.c_uint64]
            app.CGEventKeyboardSetUnicodeString.argtypes = [
                ctypes.c_void_p, ctypes.c_ulong, ctypes.POINTER(ctypes.c_uint16),
            ]
            app.AXIsProcessTrusted.restype = ctypes.c_bool
            app.AXIsProcessTrustedWithOptions.restype = ctypes.c_bool
            app.AXIsProcessTrustedWithOptions.argtypes = [ctypes.c_void_p]
            cf.CFRelease.argtypes = [ctypes.c_void_p]
            cf.CFDictionaryCreate.restype = ctypes.c_void_p
            cf.CFDictionaryCreate.argtypes = [
                ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p), ctypes.POINTER(ctypes.c_void_p),
                ctypes.c_long, ctypes.c_void_p, ctypes.c_void_p,
            ]
            self.app, self.cf = app, cf
        except Exception:
            self.app = None

    def allowed(self):
        """True or False once macOS can tell us; None when it cannot be checked."""
        if not self.app:
            return None
        return bool(self.app.AXIsProcessTrusted())

    def ask(self):
        """Makes macOS show its own "allow in Accessibility" window, once per run."""
        if self.asked:
            return
        self.asked = True
        try:
            key = ctypes.c_void_p.in_dll(self.app, "kAXTrustedCheckOptionPrompt")
            yes = ctypes.c_void_p.in_dll(self.cf, "kCFBooleanTrue")
            key_rules = ctypes.addressof(ctypes.c_char.in_dll(self.cf, "kCFTypeDictionaryKeyCallBacks"))
            value_rules = ctypes.addressof(ctypes.c_char.in_dll(self.cf, "kCFTypeDictionaryValueCallBacks"))
            options = self.cf.CFDictionaryCreate(
                None, (ctypes.c_void_p * 1)(key.value), (ctypes.c_void_p * 1)(yes.value), 1, key_rules, value_rules
            )
            self.app.AXIsProcessTrustedWithOptions(options)
            self.cf.CFRelease(options)
        except Exception as error:
            print(f"could not ask for Accessibility permission: {error}", file=sys.stderr, flush=True)

    def press(self, code, flags=None):
        """Presses one key. flags=None keeps whatever modifiers are held; 0 means none; COMMAND adds Cmd."""
        if not self.app:
            using = (" using command down" if flags == COMMAND else
                     " using control down" if flags and flags & CONTROL else "")
            result = subprocess.run(
                ["osascript", "-e", f'tell application "System Events" to key code {code}{using}'],
                capture_output=True, text=True, timeout=5,
            )
            if result.returncode != 0:
                raise RuntimeError(result.stderr.strip() or "System Events refused the key press")
            return
        if not self.allowed():
            self.ask()
            raise RuntimeError(
                "Accessibility is off for the helper's python3 process; allow /usr/bin/python3 "
                "in System Settings > Privacy & Security > Accessibility"
            )
        for down in (True, False):
            event = self.app.CGEventCreateKeyboardEvent(None, code, down)
            if not event:
                raise RuntimeError("macOS could not create the keyboard event")
            if flags is not None:
                self.app.CGEventSetFlags(event, flags)
            self.app.CGEventPost(0, event)  # 0 = as if from the keyboard itself
            self.cf.CFRelease(event)

    def type_text(self, backspaces, text):
        """Types what the phone's keyboard produced: deletions first, then the new characters."""
        if not self.app:
            raise RuntimeError("macOS keyboard events are unavailable")
        for _ in range(backspaces):
            self.press(BACKSPACE_KEY, 0)
        for char in text:
            if char in "\r\n":
                self.press(RETURN_KEY, 0)
            elif char == "\t":
                self.press(TAB_KEY, 0)
            elif ord(char) >= 32 and ord(char) != 127:
                units = char.encode("utf-16-le")
                count = len(units) // 2
                string = (ctypes.c_uint16 * count).from_buffer_copy(units)
                for down in (True, False):
                    event = self.app.CGEventCreateKeyboardEvent(None, 0, down)
                    if not event:
                        raise RuntimeError("macOS could not create the keyboard event")
                    self.app.CGEventSetFlags(event, 0)
                    self.app.CGEventKeyboardSetUnicodeString(event, count, string)
                    self.app.CGEventPost(0, event)
                    self.cf.CFRelease(event)


keys = Keys()


# ---- pointer (relative movement and real mouse clicks) ------------------

class Point(ctypes.Structure):
    _fields_ = [("x", ctypes.c_double), ("y", ctypes.c_double)]


class Size(ctypes.Structure):
    _fields_ = [("width", ctypes.c_double), ("height", ctypes.c_double)]


class Rect(ctypes.Structure):
    _fields_ = [("origin", Point), ("size", Size)]


def clamp_pointer(x, y, bounds):
    """Stay on an actual display, not the empty gaps between displays."""
    candidates = [(max(bx, min(bx + w - 1, x)), max(by, min(by + h - 1, y)))
                  for bx, by, w, h in bounds if w > 0 and h > 0]
    if not candidates:
        raise RuntimeError("No active display was found")
    return min(candidates, key=lambda p: (p[0] - x) ** 2 + (p[1] - y) ** 2)


def movement_payload(data):
    if not isinstance(data, dict) or set(data) != {"dx", "dy"}:
        raise ValueError("Expected dx and dy")
    values = (data["dx"], data["dy"])
    if any(isinstance(v, bool) or not isinstance(v, (int, float)) or
           not math.isfinite(v) or abs(v) > 2048 for v in values):
        raise ValueError("Invalid movement")
    return values


def typing_payload(data):
    if not isinstance(data, dict) or set(data) != {"backspaces", "text"}:
        raise ValueError("Expected backspaces and text")
    backspaces, text = data["backspaces"], data["text"]
    if isinstance(backspaces, bool) or not isinstance(backspaces, int) or not 0 <= backspaces <= MAX_BACKSPACES:
        raise ValueError("Invalid backspaces")
    if not isinstance(text, str) or len(text) > MAX_TYPED:
        raise ValueError("Invalid text")
    return backspaces, text


class Pointer:
    def __init__(self):
        self.app = keys.app
        if not self.app:
            return
        app = self.app
        app.CGEventCreate.argtypes = [ctypes.c_void_p]
        app.CGEventCreate.restype = ctypes.c_void_p
        app.CGEventGetLocation.argtypes = [ctypes.c_void_p]
        app.CGEventGetLocation.restype = Point
        app.CGEventCreateMouseEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint32, Point, ctypes.c_uint32]
        app.CGEventCreateMouseEvent.restype = ctypes.c_void_p
        app.CGEventSetIntegerValueField.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int64]
        app.CGGetActiveDisplayList.argtypes = [ctypes.c_uint32, ctypes.POINTER(ctypes.c_uint32),
                                             ctypes.POINTER(ctypes.c_uint32)]
        app.CGDisplayBounds.argtypes = [ctypes.c_uint32]
        app.CGDisplayBounds.restype = Rect
        try:  # the fixed-argument form; the older variadic one cannot be called safely from ctypes
            app.CGEventCreateScrollWheelEvent2.restype = ctypes.c_void_p
            app.CGEventCreateScrollWheelEvent2.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_uint32,
                                                           ctypes.c_int32, ctypes.c_int32, ctypes.c_int32]
        except AttributeError:
            pass

    def check(self):
        if not self.app:
            raise RuntimeError("macOS mouse events are unavailable")
        if not keys.allowed():
            keys.ask()
            raise PermissionError("Allow python3 in Accessibility, then restart the Mac Remote helper")

    def location(self):
        event = self.app.CGEventCreate(None)
        if not event:
            raise RuntimeError("macOS could not read the cursor position")
        try:
            return self.app.CGEventGetLocation(event)
        finally:
            keys.cf.CFRelease(event)

    def post(self, event_type, point, button=0, count=1):
        event = self.app.CGEventCreateMouseEvent(None, event_type, point, button)
        if not event:
            raise RuntimeError("macOS could not create the mouse event")
        try:
            self.app.CGEventSetIntegerValueField(event, 1, count)  # kCGMouseEventClickState
            # No modifiers: a Ctrl or Cmd left over from a swipe or zoom shortcut must not turn
            # a plain click into a right-click.
            self.app.CGEventSetFlags(event, 0)
            self.app.CGEventPost(0, event)
        finally:
            keys.cf.CFRelease(event)

    def move(self, dx, dy, dragging=False):
        self.check()
        point = self.location()
        ids, count = (ctypes.c_uint32 * 32)(), ctypes.c_uint32(0)
        if self.app.CGGetActiveDisplayList(32, ids, ctypes.byref(count)) != 0:
            raise RuntimeError("macOS could not read the displays")
        bounds = []
        for display in ids[:count.value]:
            rect = self.app.CGDisplayBounds(display)
            bounds.append((rect.origin.x, rect.origin.y, rect.size.width, rect.size.height))
        x, y = clamp_pointer(point.x + dx, point.y + dy, bounds)
        self.post(6 if dragging else 5, Point(x, y))  # left dragged / ordinary movement

    rest_x = rest_y = 0.0  # fractions of a pixel carried over to the next scroll

    def scroll(self, dx, dy):
        """Scrolls by pixels the way the fingers move: dragging down brings the content down."""
        self.check()
        self.rest_x += dx
        self.rest_y += dy
        x, y = int(self.rest_x), int(self.rest_y)
        self.rest_x -= x
        self.rest_y -= y
        if not x and not y:
            return
        if not hasattr(self.app, "CGEventCreateScrollWheelEvent2"):
            raise RuntimeError("This macOS version cannot scroll from the helper")
        event = self.app.CGEventCreateScrollWheelEvent2(None, 0, 2, y, x, 0)  # 0 = pixel units
        if not event:
            raise RuntimeError("macOS could not create the scroll event")
        try:
            self.app.CGEventSetFlags(event, 0)
            self.app.CGEventPost(0, event)
        finally:
            keys.cf.CFRelease(event)

    def click(self, kind):
        self.check()
        point = self.location()
        right = kind == "right"
        for count in range(1, 3 if kind == "double" else 2):
            self.post(3 if right else 1, point, 1 if right else 0, count)
            self.post(4 if right else 2, point, 1 if right else 0, count)
            if kind == "double" and count == 1:
                time.sleep(0.06)


pointer = Pointer()


# ---- held-button dragging ------------------------------------------------

DRAG_LEASE_SECONDS = 2.5
DRAG_TICKET_SECONDS = 5.0


def drag_payload(data, movement=False):
    expected = {"session", "seq", "dx", "dy"} if movement else {"session", "seq"}
    if not isinstance(data, dict) or set(data) != expected:
        raise ValueError("Invalid drag input")
    session, seq = data["session"], data["seq"]
    if not isinstance(session, str) or not re.fullmatch(r"[0-9a-f]{32}", session):
        raise ValueError("Invalid drag session")
    if type(seq) is not int or not 0 < seq < 2 ** 53:
        raise ValueError("Invalid drag sequence")
    delta = movement_payload({"dx": data["dx"], "dy": data["dy"]}) if movement else (0, 0)
    return session, seq, *delta


class Drag:
    """Single-use Mac-issued tickets; an expiring hold cannot be restarted by delayed traffic."""
    def __init__(self, mouse):
        self.mouse = mouse
        self.lock = threading.RLock()
        self.tickets = {}
        self.session = None
        self.seq = 0
        self.deadline = 0
        self.timer = None

    def ticket(self):
        with self.lock:
            now = time.monotonic()
            self.tickets = {key: until for key, until in self.tickets.items() if until > now}
            if len(self.tickets) >= 64:
                self.tickets.pop(next(iter(self.tickets)))
            key = secrets.token_hex(16)
            self.tickets[key] = now + DRAG_TICKET_SECONDS
            return key

    def _release(self):
        if self.timer:
            self.timer.cancel()
            self.timer = None
        if self.session is not None:
            # Keep the active session if posting fails, so another cleanup can try releasing it.
            try:
                self.mouse.post(2, self.mouse.location())
            except Exception:
                self._watch(0.5)
                raise
            self.session = None

    def _expire(self):
        with self.lock:
            if self.session is None:
                return
            remaining = self.deadline - time.monotonic()
            if remaining > 0:
                self._watch(remaining)
            else:
                try:
                    self._release()
                except Exception:
                    pass  # _release retained the session and scheduled another attempt.

    def _watch(self, seconds=DRAG_LEASE_SECONDS):
        self.timer = threading.Timer(seconds, self._expire)
        self.timer.daemon = True
        self.timer.start()

    def command(self, kind, session, seq, dx=0, dy=0):
        with self.lock:
            now = time.monotonic()
            if kind == "drag-end":
                self.tickets.pop(session, None)  # End before start invalidates its ticket too.
                if self.session == session:
                    self._release()  # End is idempotent and always safe, regardless of sequence.
                return
            if self.session is not None and now >= self.deadline:
                self._release()
            if kind == "drag-start":
                until = self.tickets.pop(session, 0)
                if until <= now:
                    raise ValueError("Drag session expired")
                self._release()
                self.mouse.check()
                self.session, self.seq = session, seq
                self.deadline = now + DRAG_LEASE_SECONDS
                self._watch()
                try:
                    self.mouse.post(1, self.mouse.location())
                except Exception:
                    self._release()
                    raise
                return
            if self.session != session or seq <= self.seq:
                raise ValueError("Drag session expired or out of order")
            try:
                if kind == "drag-move":
                    self.mouse.move(dx, dy, dragging=True)
                self.seq = seq
                self.deadline = time.monotonic() + DRAG_LEASE_SECONDS
            except Exception:
                self._release()
                raise

    def close(self):
        with self.lock:
            self._release()
            self.tickets.clear()


drag = Drag(pointer)
atexit.register(drag.close)


# ---- Bluetooth ----------------------------------------------------------

BLUETOOTH_CACHE_SECONDS = 4
BLUETOOTH_RETRY_SECONDS = 60
# Reading through Mac Remote.app opens the app, so it is asked less often and never on the request thread.
BLUETOOTH_APP_CACHE_SECONDS = 10
BLUETOOTH_FIRST_READ_SECONDS = 1.5


BLUETOOTH_SET_WAIT_SECONDS = 4.0
BLUETOOTH_CHILD_TIMEOUT = 12
# install.sh builds this small app next to the helper. macOS only lets something with its own entry
# under Privacy & Security > Bluetooth switch Bluetooth, and python3 started at login cannot get one.
BLUETOOTH_APP = os.path.join(os.path.dirname(os.path.abspath(__file__)), "Mac Remote.app")
BLUETOOTH_APP_TIMEOUT = 80  # the app waits up to a minute for the answer to macOS's question
BLUETOOTH_SETTINGS = "x-apple.systempreferences:com.apple.preference.security?Privacy_Bluetooth"


def bluetooth_app(mode):
    """Asks Mac Remote.app to switch Bluetooth ("on"/"off") or only to request access ("ask").
    Returns (state, access) with access "allowed", "denied" or "unanswered"; None when the app
    is not installed. It is opened through macOS so that the access belongs to the app."""
    if not os.path.isdir(BLUETOOTH_APP):
        return None
    handle, path = tempfile.mkstemp(prefix="bluetooth-", suffix=".txt", dir=os.path.dirname(BLUETOOTH_APP))
    os.close(handle)
    try:
        subprocess.run(["/usr/bin/open", "-W", "-n", "-g", "-a", BLUETOOTH_APP, "--args", mode, path],
                       capture_output=True, text=True, timeout=BLUETOOTH_APP_TIMEOUT)
        with open(path) as answer:
            parts = answer.read().split()
    finally:
        try:
            os.unlink(path)
        except OSError:
            pass
    if len(parts) != 2 or parts[0] not in ("0", "1"):
        raise RuntimeError("Mac Remote's Bluetooth switch did not answer")
    if mode != "ask" or parts[1] != "allowed":  # plain reads would fill the log
        print(f"bluetooth: asked for {mode}; state is now {'on' if parts[0] == '1' else 'off'}, "
              f"access {parts[1]}", file=sys.stderr, flush=True)
    return parts[0] == "1", parts[1]


def corefoundation_run_loop(seconds):
    """Lets CoreFoundation finish handing a request over before the short-lived process exits."""
    try:
        cf = ctypes.CDLL("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
        mode = ctypes.c_void_p.in_dll(cf, "kCFRunLoopDefaultMode")
        cf.CFRunLoopRunInMode.restype = ctypes.c_int32
        cf.CFRunLoopRunInMode.argtypes = [ctypes.c_void_p, ctypes.c_double, ctypes.c_bool]
        cf.CFRunLoopRunInMode(mode, seconds, False)
    except Exception:
        time.sleep(seconds)


def bluetooth_child(want):
    """Runs in a separate process (see Bluetooth.run): reads or sets the Mac's Bluetooth power and
    prints 1 or 0. Kept out of the server so that macOS refusing Bluetooth access cannot stop the helper.

    What macOS answers about a switch goes to stderr, so the log says what was asked, what macOS
    returned, and what the state ended up being. stdout stays just the 0 or 1 the server reads."""
    lib = ctypes.CDLL("/System/Library/Frameworks/IOBluetooth.framework/IOBluetooth")
    lib.IOBluetoothPreferenceGetControllerPowerState.restype = ctypes.c_int
    lib.IOBluetoothPreferenceSetControllerPowerState.argtypes = [ctypes.c_int]
    lib.IOBluetoothPreferenceSetControllerPowerState.restype = ctypes.c_int

    def state():
        return bool(lib.IOBluetoothPreferenceGetControllerPowerState())

    if want is None:
        print(1 if state() else 0)
        return

    asked = "on" if want else "off"
    result = lib.IOBluetoothPreferenceSetControllerPowerState(1 if want else 0)
    print(f"bluetooth: asked macOS for {asked}; it returned {result}", file=sys.stderr, flush=True)
    corefoundation_run_loop(0.3)  # the request leaves this process through CoreFoundation
    deadline = time.time() + BLUETOOTH_SET_WAIT_SECONDS
    while time.time() < deadline and state() != want:
        time.sleep(0.1)
    final = state()
    print(f"bluetooth: state is now {'on' if final else 'off'}", file=sys.stderr, flush=True)
    print(1 if final else 0)


class Bluetooth:
    """The Mac's Bluetooth state. With Mac Remote.app installed, both reading and switching go
    through it: python3 has no Bluetooth access of its own, so macOS tells it "off" whatever the
    real state is. Without the app, the python child process is the only way left."""

    def __init__(self):
        self.value = None
        self.checked = 0.0
        self.failed_until = 0.0
        self.switching = threading.Lock()
        self.refreshing = threading.Lock()
        self.generation = 0  # bumped by every switch, so an older background read cannot overwrite it

    def run(self, arg):
        result = subprocess.run([sys.executable, os.path.abspath(__file__), "--bluetooth", arg],
                                capture_output=True, text=True, timeout=BLUETOOTH_CHILD_TIMEOUT)
        out = result.stdout.strip()
        if result.returncode != 0 or out not in ("0", "1"):
            raise RuntimeError(result.stderr.strip().splitlines()[-1] if result.stderr.strip()
                               else f"macOS did not allow Bluetooth access (exit {result.returncode})")
        return out == "1"

    def has_app(self):
        return os.path.isdir(BLUETOOTH_APP)

    def refresh(self, generation):
        """Asks Mac Remote.app for the state, off the request thread: opening an app takes a moment."""
        try:
            answer = bluetooth_app("ask")
            value = answer[0] if answer and answer[1] == "allowed" else None
        except Exception as error:
            value = None
            print(f"could not read Bluetooth: {error}", file=sys.stderr, flush=True)
        finally:
            self.refreshing.release()
        if generation != self.generation:
            return
        self.value = value
        self.checked = time.time()
        if value is None:
            self.failed_until = self.checked + BLUETOOTH_RETRY_SECONDS

    def read(self):
        """True or False, or None when macOS will not say. Remembered briefly so status stays quick."""
        now = time.time()
        if now < self.failed_until:
            return None
        if self.has_app():
            if now - self.checked >= BLUETOOTH_APP_CACHE_SECONDS and self.refreshing.acquire(blocking=False):
                first = self.checked == 0.0
                thread = threading.Thread(target=self.refresh, args=(self.generation,), daemon=True)
                thread.start()
                if first:
                    thread.join(BLUETOOTH_FIRST_READ_SECONDS)
            return self.value
        if now - self.checked < BLUETOOTH_CACHE_SECONDS:
            return self.value
        try:
            self.value = self.run("read")
            self.checked = now
        except Exception as error:
            self.value = None
            self.failed_until = now + BLUETOOTH_RETRY_SECONDS
            print(f"could not read Bluetooth: {error}", file=sys.stderr, flush=True)
        return self.value

    def toggle(self):
        if not self.switching.acquire(blocking=False):
            raise RuntimeError("Bluetooth is still switching; answer any question on the Mac first")
        try:
            self.generation += 1
            self.failed_until = 0.0
            if self.has_app():
                self.switch_with_app()
            else:
                self.switch_without_app()
        finally:
            self.switching.release()

    def refuse(self, access, kept=""):
        if access == "unanswered":
            raise RuntimeError(kept + "Click Allow on the Mac when it asks whether Mac Remote may "
                                      "use Bluetooth, then tap again.")
        subprocess.run(["/usr/bin/open", BLUETOOTH_SETTINGS], capture_output=True, timeout=8)
        raise RuntimeError(kept + "Switch Mac Remote on under System Settings > Privacy & Security "
                                  "> Bluetooth, then tap again.")

    def switch_with_app(self):
        # The state to flip comes from the app too; python3's own answer is not to be trusted.
        current, access = bluetooth_app("ask")
        if access != "allowed":
            self.value, self.checked = None, 0.0
            self.refuse(access)
        want = not current
        self.value, access = bluetooth_app("on" if want else "off")
        if self.value != want:
            # macOS can report the change a moment after the switch, so ask once more before
            # telling the user it did not happen.
            self.value, access = bluetooth_app("ask")
        self.checked = time.time()
        if self.value != want:
            kept = (f"macOS kept Bluetooth {'on' if self.value else 'off'} when asked to switch it "
                    f"{'on' if want else 'off'}. ")
            if access != "allowed":
                self.refuse(access, kept)
            raise RuntimeError(kept + "Mac Remote is allowed under System Settings > Privacy & Security "
                                      "> Bluetooth, so macOS refused for another reason.")

    def switch_without_app(self):
        self.checked = 0.0
        current = self.read()
        if current is None:
            raise RuntimeError("Bluetooth could not be read on this Mac")
        want = not current
        self.value = self.run("on" if want else "off")
        self.checked = time.time()
        if self.value != want:
            self.value = self.run("read")
            self.checked = time.time()
        if self.value != want:
            raise RuntimeError(f"macOS kept Bluetooth {'on' if self.value else 'off'} when asked to switch it "
                               f"{'on' if want else 'off'}. Run install.sh again so the Mac can ask for "
                               "Bluetooth access (System Settings > Privacy & Security > Bluetooth).")


bluetooth = Bluetooth()


# ---- keep awake ---------------------------------------------------------

class KeepAwake:
    """One event-driven sleep assertion, independent of phone traffic; off on restart."""
    def __init__(self):
        self.process = None
        self.lock = threading.Lock()

    def active(self):
        with self.lock:
            return self.process is not None and self.process.poll() is None

    def set(self, enabled):
        with self.lock:
            if not enabled:
                self._stop()
                return False
            if self.process is not None and self.process.poll() is None:
                return True
            self.process = subprocess.Popen(
                ["/usr/bin/caffeinate", "-d", "-i", "-w", str(os.getpid())],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            try:
                # Catch immediate assertion/startup failures before reporting success.
                try:
                    self.process.wait(timeout=0.2)
                except subprocess.TimeoutExpired:
                    pass
                else:
                    raise RuntimeError("macOS could not start keep-awake")
                wake()  # Once only; no activity loop or phone heartbeat.
            except Exception:
                self._stop()
                raise
            return True

    def _stop(self):
        process = self.process
        if process is None:
            return
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=1)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
        else:
            process.wait()
        self.process = None

    def close(self):
        with self.lock:
            self._stop()


keep_awake = KeepAwake()
atexit.register(keep_awake.close)


# ---- wake and unlock ----------------------------------------------------

UNLOCK_KEY_FILE = os.path.join(HOME, "unlock-key")
UNLOCK_WINDOW_FILE = os.path.join(HOME, "unlock-window")
UNLOCK_SERVICE = "Mac Remote unlock"  # the Keychain item install.sh --unlock saves the password under
UNLOCK_WINDOW_SECONDS = 120
UNLOCK_NONCE_SECONDS = 30
UNLOCK_MAX_FAILURES = 3
UNLOCK_WAIT_SECONDS = 4.0
WAKE_SETTLE_SECONDS = 1.2


def wake():
    """Lights the screen up, as if someone touched the Mac. A sleeping screen ignores posted keys."""
    process = subprocess.Popen(["/usr/bin/caffeinate", "-u", "-t", "2"],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    threading.Thread(target=process.wait, daemon=True).start()


def screen_locked():
    """True while the lock screen is showing, False when the Mac is unlocked, None when macOS will not say."""
    app, cf = keys.app, keys.cf
    if not app:
        return None
    try:
        app.CGSessionCopyCurrentDictionary.restype = ctypes.c_void_p
        cf.CFStringCreateWithCString.restype = ctypes.c_void_p
        cf.CFStringCreateWithCString.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_uint32]
        cf.CFDictionaryGetValue.restype = ctypes.c_void_p
        cf.CFDictionaryGetValue.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
        cf.CFBooleanGetValue.restype = ctypes.c_bool
        cf.CFBooleanGetValue.argtypes = [ctypes.c_void_p]
        session = app.CGSessionCopyCurrentDictionary()
        if not session:
            return None
        key = cf.CFStringCreateWithCString(None, b"CGSSessionScreenIsLocked", 0x08000100)
        try:
            value = cf.CFDictionaryGetValue(session, key)  # the key is missing while unlocked
            return bool(value and cf.CFBooleanGetValue(value))
        finally:
            cf.CFRelease(key)
            cf.CFRelease(session)
    except Exception:
        return None


class NotSetUp(Exception):
    """Fingerprint unlock has no saved password, no registered phone, or no open registration window."""


class Refused(Exception):
    """The phone's proof was wrong or too old."""


class Unlock:
    """Types the Mac's password into the lock screen once the phone proves it passed its fingerprint check.

    The password stays in this Mac's Keychain. The phone holds a random key behind its fingerprint and
    proves it with an HMAC over a single-use nonce, so neither the password nor the key crosses the
    network at unlock time and a recorded request cannot be replayed. Nothing here logs the password."""

    def __init__(self):
        self.nonce = None  # (value, expires)
        self.failures = 0
        self.busy = threading.Lock()

    def key(self):
        try:
            with open(UNLOCK_KEY_FILE) as f:
                value = f.read().strip()
        except OSError:
            return None
        return value if re.fullmatch(r"[0-9a-f]{64}", value) else None

    def ready(self):
        return self.key() is not None

    def window_open(self):
        try:
            with open(UNLOCK_WINDOW_FILE) as f:
                return float(f.read().strip()) > time.time()
        except (OSError, ValueError):
            return False

    def open_window(self):
        os.makedirs(HOME, exist_ok=True)
        self.write(UNLOCK_WINDOW_FILE, str(time.time() + UNLOCK_WINDOW_SECONDS))

    @staticmethod
    def write(path, text):
        handle = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(handle, "w") as f:
            f.write(text)
        os.chmod(path, 0o600)

    def forget(self):
        self.nonce = None
        for path in (UNLOCK_KEY_FILE, UNLOCK_WINDOW_FILE):
            try:
                os.unlink(path)
            except OSError:
                pass

    def password(self):
        result = subprocess.run(["/usr/bin/security", "find-generic-password", "-a", getpass.getuser(),
                                 "-s", UNLOCK_SERVICE, "-w"], capture_output=True, text=True, timeout=10)
        text = result.stdout.rstrip("\n")
        return text if result.returncode == 0 and text else None

    def register(self, key):
        """Accepts the phone's key, only inside the two minutes after `install.sh --unlock`."""
        if not self.window_open() or self.password() is None:
            raise NotSetUp("Run install.sh --unlock on the Mac first")
        self.write(UNLOCK_KEY_FILE, key)
        try:
            os.unlink(UNLOCK_WINDOW_FILE)
        except OSError:
            pass
        self.failures = 0
        print("unlock: a phone was registered for fingerprint unlock", flush=True)
        # Bring up macOS's one-time question about System Events now, while someone is at the Mac;
        # it is the second way of typing and cannot be answered from the lock screen.
        threading.Thread(target=lambda: subprocess.run(
            ["/usr/bin/osascript", "-e", 'tell application "System Events" to count processes'],
            capture_output=True, timeout=60), daemon=True).start()

    def challenge(self):
        if not self.ready():
            raise NotSetUp("No phone is registered")
        self.nonce = (secrets.token_hex(16), time.time() + UNLOCK_NONCE_SECONDS)
        return self.nonce[0]

    def failed(self, why):
        self.failures += 1
        print(f"unlock: failed ({why}), {self.failures} of {UNLOCK_MAX_FAILURES}", file=sys.stderr, flush=True)
        if self.failures >= UNLOCK_MAX_FAILURES:
            self.forget()
            self.failures = 0
            print("unlock: switched off after repeated failures; run install.sh --unlock to set it up again",
                  file=sys.stderr, flush=True)

    def type_with_keys(self, password):
        with lock:
            keys.type_text(0, password)
            keys.press(RETURN_KEY, 0)

    def type_with_system_events(self, password):
        quoted = password.replace("\\", "\\\\").replace('"', '\\"')
        script = f'tell application "System Events"\nkeystroke "{quoted}"\nkey code {RETURN_KEY}\nend tell\n'
        # The script goes in through stdin: arguments of a running command are visible to other programs.
        result = subprocess.run(["/usr/bin/osascript", "-"], input=script, capture_output=True, text=True, timeout=10)
        if result.returncode != 0:
            raise RuntimeError("System Events refused")

    def wait_unlocked(self):
        deadline = time.time() + UNLOCK_WAIT_SECONDS
        while time.time() < deadline:
            if screen_locked() is False:
                return True
            time.sleep(0.2)
        return False

    def unlock(self, nonce, proof):
        if not self.busy.acquire(blocking=False):
            raise RuntimeError("An unlock is already running")
        try:
            key = self.key()
            if not key:
                raise NotSetUp("No phone is registered")
            saved, self.nonce = self.nonce, None  # a nonce is good for one try
            if not saved or saved[1] < time.time() or not hmac.compare_digest(saved[0], nonce):
                raise Refused("That request was too old")
            expected = hmac.new(bytes.fromhex(key), saved[0].encode(), "sha256").hexdigest()
            if not hmac.compare_digest(expected, proof):
                self.failed("the phone's proof did not match")
                raise Refused("The phone's proof did not match")
            wake()
            if screen_locked() is not True:
                return  # the password is only ever typed into the lock screen
            pointer.check()
            password = self.password()
            if password is None:
                raise NotSetUp("The saved password is missing from the Keychain")
            time.sleep(WAKE_SETTLE_SECONDS)
            for route in (self.type_with_keys, self.type_with_system_events):
                if screen_locked() is not True:
                    break
                try:
                    route(password)
                except Exception as error:  # the message could quote the script, so only its kind is logged
                    print(f"unlock: {route.__name__} failed ({type(error).__name__})", file=sys.stderr, flush=True)
                    continue
                if self.wait_unlocked():
                    break
            if screen_locked() is not False:
                self.failed("the Mac stayed locked")
                raise RuntimeError("The Mac stayed locked")
            self.failures = 0
            print("unlock: the Mac was unlocked from the phone", flush=True)
        finally:
            self.busy.release()


unlock = Unlock()


def unlock_payload(data):
    if not isinstance(data, dict) or set(data) != {"nonce", "proof"}:
        raise ValueError("Expected nonce and proof")
    nonce, proof = data["nonce"], data["proof"]
    if not all(isinstance(v, str) and v.isascii() for v in (nonce, proof)) or \
            not re.fullmatch(r"[0-9a-f]{32}", nonce) or not re.fullmatch(r"[0-9a-f]{64}", proof):
        raise ValueError("Invalid proof")
    return nonce, proof


def register_payload(data):
    if not isinstance(data, dict) or set(data) != {"key"} or not isinstance(data["key"], str) or \
            not re.fullmatch(r"[0-9a-f]{64}", data["key"]):
        raise ValueError("Invalid key")
    return (data["key"],)


def test_media():
    """Exercise the Mac's key path directly, without a phone or network request."""
    print("Mac Remote media-key test")
    print("Click the player window you want to test. The test starts in 5 seconds.", flush=True)
    for remaining in range(5, 0, -1):
        print(f"Starting in {remaining}...", flush=True)
        time.sleep(1)
    for name, code in MEDIA_KEYS.items():
        try:
            keys.press(code)
            print(f"{name}: event posted to macOS", flush=True)
        except Exception as error:
            print(f"{name}: FAILED: {error}", file=sys.stderr, flush=True)
        time.sleep(1)


# ---- files sent from the phone ------------------------------------------

FILES_DIR = os.path.join(os.path.expanduser("~"), "Desktop", "remote-media")
FILE_CHUNK = 1 << 20
FILE_IDLE_SECONDS = 30  # a transfer that stalls this long is dropped
FILE_SPARE_BYTES = 64 << 20  # never fill the disk to the last byte
FILE_NAME_BYTES = 200
files_lock = threading.Lock()
files_swept = set()


class NoSpace(Exception):
    pass


def safe_file_name(raw):
    """The file's own name only: no folders, hidden names or control characters."""
    name = unicodedata.normalize("NFC", urllib.parse.unquote(raw or ""))
    name = name.replace("\\", "/").rsplit("/", 1)[-1].replace(":", "-")
    name = "".join(c for c in name if unicodedata.category(c)[0] != "C").strip().lstrip(".").strip()
    stem, ext = os.path.splitext(name)
    if len(ext.encode()) > 32:
        stem, ext = name, ""
    while stem and len((stem + ext).encode()) > FILE_NAME_BYTES:
        stem = stem[:-1]
    return (stem + ext) if stem else "file" + ext if ext and name else "file"


def free_file_name(folder, name):
    """`name`, or "name 2.ext", "name 3.ext"... so nothing already there is overwritten."""
    stem, ext = os.path.splitext(name)
    candidate, number = name, 1
    while os.path.lexists(os.path.join(folder, candidate)):
        number += 1
        candidate = f"{stem} {number}{ext}"
    return candidate


def chunked_body(stream):
    """Yields the pieces of a `Transfer-Encoding: chunked` body, for a file whose size the phone does not know."""
    while True:
        line = stream.readline(64)
        if not line.endswith(b"\n"):
            raise ConnectionError("upload ended early")
        size = int(line.split(b";")[0].strip(), 16)
        if size == 0:
            while stream.readline(1024) not in (b"\r\n", b"\n", b""):
                pass
            return
        while size:
            piece = stream.read(min(FILE_CHUNK, size))
            if not piece:
                raise ConnectionError("upload ended early")
            size -= len(piece)
            yield piece
        stream.readline(8)


def sized_body(stream, length):
    while length:
        piece = stream.read(min(FILE_CHUNK, length))
        if not piece:
            raise ConnectionError("upload ended early")
        length -= len(piece)
        yield piece


FILE_KINDS = [(b"\xff\xd8\xff", ".jpg"), (b"\x89PNG\r\n\x1a\n", ".png"), (b"GIF8", ".gif"), (b"%PDF-", ".pdf"),
              (b"PK\x03\x04", ".zip"), (b"ID3", ".mp3"), (b"OggS", ".ogg"), (b"fLaC", ".flac"), (b"\x1aE\xdf\xa3", ".mkv")]
RIFF_KINDS = {b"WEBP": ".webp", b"WAVE": ".wav", b"AVI ": ".avi"}
BOX_KINDS = {b"heic": ".heic", b"heix": ".heic", b"mif1": ".heic", b"avif": ".avif", b"qt  ": ".mov", b"M4A ": ".m4a",
             b"3gp4": ".3gp", b"3gp5": ".3gp"}


def file_kind(head):
    """The extension the first bytes of a file point to, or "" when they are not one of the common kinds.

    Android's photo picker hands over names such as "image-35204" with no extension, which the Mac
    then cannot open.
    """
    for start, ext in FILE_KINDS:
        if head.startswith(start):
            return ext
    if head[:4] == b"RIFF":
        return RIFF_KINDS.get(head[8:12], "")
    if head[4:8] == b"ftyp":
        return BOX_KINDS.get(head[8:12], ".mp4")
    return ""


def receive_file(pieces, raw_name, length=None, folder=None):
    """Writes one file into the folder and returns the name it was saved under.

    The bytes go to a hidden part file first and are renamed into place only when complete, so a
    cancelled or broken transfer never leaves a half file behind.
    """
    folder = folder or FILES_DIR
    os.makedirs(folder, exist_ok=True)
    with files_lock:
        if folder not in files_swept:  # part files left by a helper that was stopped mid-transfer
            files_swept.add(folder)
            for old in os.listdir(folder):
                if re.fullmatch(r"\.[0-9a-f]{16}\.part", old):
                    with contextlib_suppress(OSError):
                        os.remove(os.path.join(folder, old))
    if length is not None and shutil.disk_usage(folder).free < length + FILE_SPARE_BYTES:
        raise NoSpace()
    part = os.path.join(folder, f".{secrets.token_hex(8)}.part")
    try:
        head = b""
        with open(part, "xb") as out:
            for piece in pieces:
                if len(head) < 12:
                    head += piece[:12 - len(head)]
                out.write(piece)
        name = safe_file_name(raw_name)
        if not os.path.splitext(name)[1]:
            name += file_kind(head)
        with files_lock:
            name = free_file_name(folder, name)
            os.rename(part, os.path.join(folder, name))
        return name
    except BaseException as error:
        with contextlib_suppress(OSError):
            os.remove(part)
        if isinstance(error, OSError) and error.errno == 28:  # ENOSPC
            raise NoSpace() from error
        raise


def status():
    volume, muted = read_volume()
    return {"name": computer_name(), "volume": volume, "muted": muted, "brightness": brightness.read(),
            "keys": keys.allowed(), "pointer": True, "drag": True, "keyboard": True, "gestures": True, "bluetooth": bluetooth.read(),
            "files": True, "wake": True, "locked": screen_locked(), "unlock": unlock.ready(), "keepAwake": keep_awake.active()}


ACTIONS = {
    "/volume/up": lambda: step_volume(1),
    "/volume/down": lambda: step_volume(-1),
    "/volume/mute": toggle_mute,
    "/brightness/up": lambda: brightness.step(1),
    "/brightness/down": lambda: brightness.step(-1),
    "/media/rewind": lambda: keys.press(MEDIA_KEYS["rewind"]),
    "/media/playpause": lambda: keys.press(MEDIA_KEYS["playpause"]),
    "/media/forward": lambda: keys.press(MEDIA_KEYS["forward"]),
    "/bluetooth/toggle": lambda: bluetooth.toggle(),
}


INPUT_PATHS = {"/pointer/move", "/pointer/scroll", "/pointer/left", "/pointer/double", "/pointer/right",
               "/pointer/zoomin", "/pointer/zoomout", "/pointer/swipeup", "/pointer/swipeleft",
               "/pointer/swiperight", "/media/fullscreen", "/keyboard/type",
               "/pointer/drag-start", "/pointer/drag-move", "/pointer/drag-keep", "/pointer/drag-end"}
# Routes that carry a body: (largest size in bytes, parser)
BODIES = {"/pointer/move": (256, movement_payload), "/pointer/scroll": (256, movement_payload),
          "/pointer/drag-start": (256, drag_payload), "/pointer/drag-end": (256, drag_payload),
          "/pointer/drag-keep": (256, drag_payload),
          "/pointer/drag-move": (256, lambda data: drag_payload(data, True)),
          "/keyboard/type": (8192, typing_payload),
          "/unlock": (256, unlock_payload), "/unlock/register": (256, register_payload)}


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
        if self.path == "/pointer/drag-session":
            return self.reply(200, {"session": drag.ticket()})
        if self.path == "/unlock/challenge":
            try:
                return self.reply(200, {"nonce": unlock.challenge()})
            except NotSetUp:
                return self.reply(409, {"ok": False, "error": "not set up"})
        if self.path == "/files/space":
            # The home folder's disk, read without touching the Desktop.
            return self.reply(200, {"free": max(0, shutil.disk_usage(os.path.expanduser("~")).free - FILE_SPARE_BYTES)})
        if self.path != "/status":
            return self.reply(404, {"error": "not found"})
        with lock:
            self.reply(200, status())

    def upload(self):
        """One file per request, outside the shared lock so the remote stays responsive. Names are never logged."""
        self.close_connection = True
        try:
            self.connection.settimeout(FILE_IDLE_SECONDS)
            if "chunked" in self.headers.get("Transfer-Encoding", "").lower():
                length, pieces = None, chunked_body(self.rfile)
            else:
                length = int(self.headers["Content-Length"])
                if length < 0:
                    raise ValueError("Invalid size")
                pieces = sized_body(self.rfile, length)
        except (TypeError, ValueError, OSError):
            return self.reply(400, {"ok": False, "error": "invalid input"})
        try:
            name = receive_file(pieces, self.headers.get("X-File-Name", ""), length)
        except NoSpace:
            return self.reply(507, {"ok": False, "error": "no space"})
        except PermissionError as error:
            print(f"files: macOS refused the Desktop folder: {error.strerror}", file=sys.stderr, flush=True)
            return self.reply(403, {"ok": False, "error": "folder refused"})
        except (ConnectionError, ValueError, TimeoutError):
            print("files: a transfer stopped before it finished; nothing was kept", flush=True)
            return
        except OSError as error:
            print(f"files: could not save a file: {error.strerror}", file=sys.stderr, flush=True)
            return self.reply(500, {"ok": False, "error": "save failed"})
        print(f"files: received 1 file, {os.path.getsize(os.path.join(FILES_DIR, name))} bytes", flush=True)
        self.reply(200, {"ok": True, "name": name})

    def do_POST(self):
        if not self.allowed():
            return
        if self.path == "/files/upload":
            return self.upload()
        data = None
        parse = BODIES.get(self.path)
        if parse:
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if not 0 < length <= parse[0]:
                    raise ValueError("Invalid payload size")
                self.connection.settimeout(3)
                data = parse[1](json.loads(self.rfile.read(length)))
            except (ValueError, OSError):
                return self.reply(400, {"ok": False, "error": "invalid input"})
        if self.path in ("/keep-awake/on", "/keep-awake/off"):
            try:
                active = keep_awake.set(self.path == "/keep-awake/on")
                return self.reply(200, {"keepAwake": active})
            except Exception as error:
                print(f"keep-awake failed: {error}", file=sys.stderr, flush=True)
                return self.reply(500, {"ok": False, "error": "keep-awake failed"})
        if self.path in ("/wake", "/unlock", "/unlock/register"):
            # These wait on the Mac, so they stay outside the shared lock; nothing sent here is logged.
            try:
                if self.path == "/wake":
                    wake()
                elif self.path == "/unlock":
                    unlock.unlock(*data)
                else:
                    unlock.register(*data)
                return self.reply(200, {"ok": True, "locked": screen_locked()})
            except NotSetUp:
                return self.reply(410 if self.path == "/unlock/register" else 409, {"ok": False, "error": "not set up"})
            except Refused:
                return self.reply(422, {"ok": False, "error": "refused"})
            except Exception as error:
                print(f"{self.path} failed: {error}", file=sys.stderr, flush=True)
                return self.reply(403 if isinstance(error, PermissionError) else 500, {"ok": False, "error": "failed"})
        if self.path in INPUT_PATHS:
            kind = self.path.rsplit("/", 1)[1]
            with lock:
                try:
                    if not kind.startswith("drag-"):
                        drag.close()
                    if kind.startswith("drag-"):
                        drag.command(kind, *data)
                    elif self.path == "/pointer/move":
                        pointer.move(*data)
                    elif self.path == "/pointer/scroll":
                        pointer.scroll(*data)
                    elif kind in SWIPE_KEYS:
                        pointer.check()
                        keys.press(SWIPE_KEYS[kind], CONTROL | ARROW)
                    elif self.path == "/keyboard/type":
                        pointer.check()
                        keys.type_text(*data)
                    elif kind in ZOOM_KEYS:
                        pointer.check()
                        keys.press(ZOOM_KEYS[kind], COMMAND)
                    else:
                        pointer.click("double" if self.path == "/media/fullscreen" else kind)
                    return self.reply(200, {"ok": True})
                except ValueError:
                    return self.reply(409, {"ok": False, "error": "drag expired"})
                except Exception as error:
                    # Never log what was typed, only that it could not be sent.
                    print(f"input action {self.path} failed: {error}", file=sys.stderr, flush=True)
                    notify_media_failure(str(error))
                    return self.reply(403 if isinstance(error, PermissionError) else 500,
                                      {"ok": False, "error": "input failed"})
        action = ACTIONS.get(self.path)
        if not action:
            return self.reply(404, {"error": "not found"})
        is_media = self.path.startswith("/media/")
        if is_media:
            print(
                f"media request {self.path} from {self.client_address[0]}; "
                f"accessibility={keys.allowed()}",
                flush=True,
            )
        # Switching Bluetooth waits for macOS to confirm the change, so it runs outside the shared
        # lock: volume, brightness and the touchpad stay responsive while it does.
        with lock if self.path != "/bluetooth/toggle" else nullcontext():
            try:
                action()
                if is_media:
                    print(f"media {self.path}: event posted to macOS", flush=True)
            except Exception as error:  # keep serving; the phone shows the unchanged level
                print(f"action {self.path} failed: {error}", file=sys.stderr, flush=True)
                if is_media or self.path.startswith("/bluetooth/"):
                    notify_media_failure(str(error))
            self.reply(200, status())


def main():
    if "--bluetooth" in sys.argv:
        arg = sys.argv[sys.argv.index("--bluetooth") + 1:][:1]
        bluetooth_child({"on": True, "off": False}.get(arg[0] if arg else "read"))
        return
    if "--unlock-window" in sys.argv:
        if unlock.password() is None:
            print("The password was not saved in the Keychain.", file=sys.stderr)
            sys.exit(1)
        unlock.open_window()
        return
    if "--unlock-forget" in sys.argv:
        unlock.forget()
        return
    if "--test-media" in sys.argv:
        test_media()
        return
    code = pairing_code()
    if "--show-code" in sys.argv:
        print(code)
        return
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    server.code = code
    print(f"Mac Remote helper listening on port {PORT}", flush=True)
    discovery = Discovery()
    discovery.start(computer_name(), server.server_address[1])
    try:
        server.serve_forever()
    finally:
        discovery.close()
        drag.close()
        keep_awake.close()
        server.server_close()


if __name__ == "__main__":
    main()
