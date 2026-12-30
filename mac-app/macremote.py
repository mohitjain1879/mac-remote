#!/usr/bin/env python3
"""Mac Remote helper: lets the Mac Remote phone app change this Mac's volume and built-in screen
brightness, switch Bluetooth on and off, press media keys, move and click the cursor, scroll, zoom,
switch desktops, and type from the phone.

Runs a small server on your Wi-Fi (port 8765). Every request must carry the 4-digit pairing code.
Uses only what ships with macOS; nothing else to install.
"""
import ctypes
import json
import math
import os
import re
import secrets
import subprocess
import sys
import tempfile
import threading
import time
from contextlib import nullcontext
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
            self.app.CGEventPost(0, event)
        finally:
            keys.cf.CFRelease(event)

    def move(self, dx, dy):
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
        self.post(5, Point(x, y))  # kCGEventMouseMoved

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


def status():
    volume, muted = read_volume()
    return {"name": computer_name(), "volume": volume, "muted": muted, "brightness": brightness.read(),
            "keys": keys.allowed(), "pointer": True, "keyboard": True, "gestures": True, "bluetooth": bluetooth.read()}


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
               "/pointer/swiperight", "/media/fullscreen", "/keyboard/type"}
# Routes that carry a body: (largest size in bytes, parser)
BODIES = {"/pointer/move": (256, movement_payload), "/pointer/scroll": (256, movement_payload),
          "/keyboard/type": (8192, typing_payload)}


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
        if self.path in INPUT_PATHS:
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
            kind = self.path.rsplit("/", 1)[1]
            with lock:
                try:
                    if self.path == "/pointer/move":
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
    server.serve_forever()


if __name__ == "__main__":
    main()
