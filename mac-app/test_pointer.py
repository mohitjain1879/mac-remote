import contextlib
import hmac
import http.client
import io
import os
import tempfile
import importlib.util
import json
import threading
import unittest
import unittest.mock
from unittest.mock import patch
from pathlib import Path

spec = importlib.util.spec_from_file_location("macremote", Path(__file__).with_name("macremote.py"))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

class PointerTests(unittest.TestCase):
    def test_bounds_with_negative_display_and_gaps(self):
        bounds = [(-1000, 0, 1000, 800), (0, 0, 1440, 900)]
        self.assertEqual(m.clamp_pointer(-1200, 10, bounds), (-1000, 10))
        self.assertEqual(m.clamp_pointer(2000, 1000, bounds), (1439, 899))
        self.assertEqual(m.clamp_pointer(0, 0, bounds), (0, 0))
        self.assertEqual(m.clamp_pointer(150, 50, [(0,0,100,100),(200,0,100,100)]), (200,50))

    def test_payload_rejects_invalid_numbers_and_shape(self):
        for data in [{"dx": True, "dy": 0}, {"dx": float("nan"), "dy": 0},
                     {"dx": 2049, "dy": 0}, {"dx": 0}, [], {"dx": 1, "dy": 2, "extra": 0}]:
            with self.assertRaises(ValueError): m.movement_payload(data)
        self.assertEqual(m.movement_payload({"dx": -2.5, "dy": 4}), (-2.5, 4))

    def test_typing_payload_and_key_order(self):
        for data in [{"text": "a"}, {"backspaces": True, "text": ""}, {"backspaces": -1, "text": ""},
                     {"backspaces": 0, "text": 5}, {"backspaces": 0, "text": "x" * 513}, "hi"]:
            with self.assertRaises(ValueError): m.typing_payload(data)
        self.assertEqual(m.typing_payload({"backspaces": 3, "text": "ok"}), (3, "ok"))
        k = m.Keys.__new__(m.Keys); k.app = unittest.mock.MagicMock(); k.cf = unittest.mock.MagicMock()
        with patch.object(k, "press") as press:
            k.type_text(2, "a\n\tb")
        self.assertEqual([c.args for c in press.call_args_list], [(51, 0), (51, 0), (36, 0), (48, 0)])
        self.assertEqual(k.app.CGEventKeyboardSetUnicodeString.call_count, 4)  # a and b, down and up

    def test_scroll_follows_the_fingers_and_keeps_fractions_of_a_pixel(self):
        pointer = m.Pointer.__new__(m.Pointer)
        pointer.app = unittest.mock.MagicMock()
        make = pointer.app.CGEventCreateScrollWheelEvent2
        with patch.object(pointer, "check"), patch.object(m.keys, "cf", unittest.mock.MagicMock()):
            pointer.scroll(3, -12.5)  # vertical first, then horizontal, in pixels
            self.assertEqual(make.call_args.args[1:], (0, 2, -12, 3, 0))
            pointer.scroll(0, -0.5)   # the half pixel left over is not lost
            self.assertEqual(make.call_args.args[1:], (0, 2, -1, 0, 0))
            pointer.scroll(0.2, 0.2)
            self.assertEqual(make.call_count, 2)

    def test_double_click_has_down_up_sequence_and_click_counts(self):
        pointer = m.Pointer.__new__(m.Pointer)
        point = m.Point(10, 20)
        with patch.object(pointer, "check"), patch.object(pointer, "location", return_value=point), patch.object(pointer, "post") as post, patch.object(m.time, "sleep"):
            pointer.click("double")
            self.assertEqual([(c.args[0], c.args[2], c.args[3]) for c in post.call_args_list], [(1,0,1),(2,0,1),(1,0,2),(2,0,2)])
            post.reset_mock(); pointer.click("right")
            self.assertEqual([(c.args[0], c.args[2], c.args[3]) for c in post.call_args_list], [(3,1,1),(4,1,1)])
            post.reset_mock(); pointer.click("left")
            self.assertEqual([(c.args[0], c.args[2], c.args[3]) for c in post.call_args_list], [(1,0,1),(2,0,1)])

    def test_http_pairing_movement_clicks_and_failure(self):
        server = m.ThreadingHTTPServer(("127.0.0.1", 0), m.Handler)
        server.code = "1234"
        thread = threading.Thread(target=server.serve_forever); thread.start()
        def request(path, code="1234", body=None):
            conn = http.client.HTTPConnection("127.0.0.1", server.server_port)
            conn.request("POST", path, json.dumps(body) if body else None, {"X-Pair-Code": code})
            response = conn.getresponse(); result = (response.status, json.loads(response.read())); conn.close(); return result
        try:
            with patch.object(m.pointer, "move") as move, patch.object(m.pointer, "click") as click, patch.object(m, "read_volume") as volume:
                self.assertEqual(request("/pointer/left", "0000")[0], 401); click.assert_not_called()
                self.assertEqual(request("/pointer/move", body={"dx": 12, "dy": -5}), (200, {"ok": True})); move.assert_called_once_with(12,-5)
                for kind in ["left", "double", "right"]:
                    self.assertEqual(request("/pointer/" + kind)[0], 200); click.assert_called_with(kind)
                self.assertEqual(request("/media/fullscreen")[0], 200); click.assert_called_with("double")
                volume.assert_not_called()
                self.assertEqual(request("/pointer/move", body={"dx": 4000, "dy": 0})[0], 400)
                with patch.object(m.pointer, "check"), patch.object(m.keys, "press") as press, patch.object(m.keys, "type_text") as typed:
                    self.assertEqual(request("/pointer/zoomin")[0], 200); press.assert_called_with(24, m.COMMAND)
                    self.assertEqual(request("/pointer/zoomout")[0], 200); press.assert_called_with(27, m.COMMAND)
                    # Three fingers: up opens Mission Control, left shows the desktop on the right.
                    for kind, key in [("swipeup", 126), ("swipeleft", 124), ("swiperight", 123)]:
                        self.assertEqual(request("/pointer/" + kind)[0], 200)
                        press.assert_called_with(key, m.CONTROL | m.ARROW)
                    self.assertEqual(request("/pointer/swipedown")[0], 404)
                    with patch.object(m.pointer, "scroll") as scroll:
                        self.assertEqual(request("/pointer/scroll", body={"dx": 0, "dy": -40}), (200, {"ok": True}))
                        scroll.assert_called_once_with(0, -40)
                        self.assertEqual(request("/pointer/scroll", body={"dx": 0})[0], 400)
                        self.assertEqual(request("/pointer/scroll", "0000", {"dx": 0, "dy": 1})[0], 401)
                        scroll.assert_called_once()
                    self.assertEqual(request("/keyboard/type", body={"backspaces": 2, "text": "hi\n"}), (200, {"ok": True}))
                    typed.assert_called_once_with(2, "hi\n")
                    self.assertEqual(request("/keyboard/type", body={"backspaces": 999, "text": ""})[0], 400)
                    self.assertEqual(request("/keyboard/type", "0000", {"backspaces": 0, "text": "x"})[0], 401)
                    typed.assert_called_once()
                with patch.object(m, "notify_media_failure") as notify:
                    click.side_effect = PermissionError("restart helper")
                    self.assertEqual(request("/pointer/left")[0], 403); notify.assert_called_once()
        finally:
            server.shutdown(); server.server_close(); thread.join(); m.bad_codes.clear()


class BluetoothTests(unittest.TestCase):
    def test_toggle_flips_the_current_state_and_status_reports_it(self):
        b = m.Bluetooth()
        calls = []
        state = {"on": True}
        def run(arg):
            calls.append(arg)
            if arg != "read": state["on"] = arg == "on"
            return state["on"]
        with patch.object(b, "run", side_effect=run):
            self.assertIs(b.read(), True)
            b.toggle(); self.assertEqual(calls[-1], "off"); self.assertIs(b.read(), False)
            b.toggle(); self.assertEqual(calls[-1], "on"); self.assertIs(b.read(), True)

    def test_refused_access_reads_as_unknown_without_retrying_every_poll(self):
        b = m.Bluetooth()
        with patch.object(b, "run", side_effect=RuntimeError("refused")) as run:
            self.assertIsNone(b.read()); self.assertIsNone(b.read())
            self.assertEqual(run.call_count, 1)
            with self.assertRaises(RuntimeError): b.toggle()

    def test_switch_macos_ignores_is_rechecked_then_reported(self):
        b = m.Bluetooth()
        calls = []
        with patch.object(b, "run", side_effect=lambda arg: calls.append(arg) or False):
            with self.assertRaises(RuntimeError) as raised:
                b.toggle()
        self.assertEqual(calls, ["read", "on", "read"])
        self.assertIn("macOS kept Bluetooth off", str(raised.exception))
        self.assertIn("Privacy & Security", str(raised.exception))

    def test_switch_confirmed_on_the_second_check_is_a_success(self):
        b = m.Bluetooth()
        state = {"on": False}
        def run(arg):
            if arg == "read":
                return state["on"]
            state["on"] = arg == "on"
            return False  # the first read-back still shows the old value
        with patch.object(b, "run", side_effect=run):
            b.toggle()
        self.assertIs(b.read(), True)

    def test_with_the_app_installed_the_state_to_flip_comes_from_the_app_not_python(self):
        # python3 has no Bluetooth access and always says "off"; the app knows it is on.
        b = m.Bluetooth()
        state = {"on": True}
        asked = []
        def app(mode):
            asked.append(mode)
            if mode != "ask": state["on"] = mode == "on"
            return state["on"], "allowed"
        with patch.object(b, "has_app", return_value=True), patch.object(b, "run", return_value=False) as run, \
             patch.object(m, "bluetooth_app", side_effect=app):
            self.assertIs(b.read(), True)
            b.toggle(); self.assertIs(b.read(), False)
            b.toggle(); self.assertIs(b.read(), True)
        self.assertEqual([mode for mode in asked if mode != "ask"], ["off", "on"])
        run.assert_not_called()

    def test_a_read_started_before_a_switch_cannot_overwrite_its_result(self):
        b = m.Bluetooth()
        with patch.object(b, "has_app", return_value=True), \
             patch.object(m, "bluetooth_app", side_effect=[(True, "allowed"), (False, "allowed")]):
            b.toggle()
        self.assertIs(b.value, False)
        b.refreshing.acquire()
        with patch.object(m, "bluetooth_app", return_value=(True, "allowed")):
            b.refresh(b.generation - 1)
        self.assertIs(b.value, False)

    def test_denied_access_opens_the_bluetooth_settings_and_says_what_to_switch_on(self):
        b = m.Bluetooth()
        with patch.object(b, "has_app", return_value=True), \
             patch.object(m, "bluetooth_app", return_value=(False, "denied")), \
             patch.object(m.subprocess, "run") as opened:
            with self.assertRaises(RuntimeError) as raised:
                b.toggle()
            self.assertIsNone(b.read())
        self.assertEqual(opened.call_args.args[0], ["/usr/bin/open", m.BLUETOOTH_SETTINGS])
        self.assertIn("Switch Mac Remote on", str(raised.exception))

    def test_unanswered_question_asks_for_allow_and_a_second_tap_is_not_queued(self):
        b = m.Bluetooth()
        with patch.object(b, "has_app", return_value=True), \
             patch.object(m, "bluetooth_app", return_value=(False, "unanswered")):
            with self.assertRaises(RuntimeError) as raised:
                b.toggle()
        self.assertIn("Click Allow", str(raised.exception))
        b.switching.acquire()
        with self.assertRaises(RuntimeError) as busy:
            b.toggle()
        self.assertIn("still switching", str(busy.exception))

    def test_a_switch_macos_ignores_with_access_allowed_is_reported(self):
        b = m.Bluetooth()
        with patch.object(b, "has_app", return_value=True), \
             patch.object(m, "bluetooth_app", return_value=(True, "allowed")) as app:
            with self.assertRaises(RuntimeError) as raised:
                b.toggle()
        self.assertEqual([call.args[0] for call in app.call_args_list], ["ask", "off", "ask"])
        self.assertIn("macOS kept Bluetooth on", str(raised.exception))

    def test_app_answer_is_read_from_its_result_file(self):
        def fake_open(command, **_):
            with open(command[-1], "w") as answer: answer.write("1 allowed\n")
        with patch.object(m.os.path, "isdir", return_value=True), \
             patch.object(m.subprocess, "run", side_effect=fake_open) as run:
            self.assertEqual(m.bluetooth_app("on"), (True, "allowed"))
        self.assertEqual(run.call_args.args[0][:5], ["/usr/bin/open", "-W", "-n", "-g", "-a"])
        self.assertEqual(run.call_args.args[0][-2], "on")

    def test_mac_message_dismisses_itself_and_opens_nothing(self):
        with patch.object(m.subprocess, "run") as run:
            run.return_value = unittest.mock.MagicMock(returncode=0, stderr="")
            m.notify_media_failure("Bluetooth refused")
        script = run.call_args.args[0][2]
        self.assertIn("display alert", script)
        self.assertIn("giving up after", script)
        self.assertNotIn("display notification", script)

    def test_http_toggle_needs_the_code_and_answers_with_status(self):
        server = m.ThreadingHTTPServer(("127.0.0.1", 0), m.Handler)
        server.code = "1234"
        thread = threading.Thread(target=server.serve_forever); thread.start()
        def request(code):
            conn = http.client.HTTPConnection("127.0.0.1", server.server_port)
            conn.request("POST", "/bluetooth/toggle", None, {"X-Pair-Code": code})
            response = conn.getresponse(); result = (response.status, json.loads(response.read())); conn.close(); return result
        try:
            with patch.object(m.bluetooth, "toggle") as toggle, patch.object(m.bluetooth, "read", return_value=False), \
                 patch.object(m, "read_volume", return_value=(50, False)), patch.object(m, "computer_name", return_value="Mac"):
                self.assertEqual(request("0000")[0], 401); toggle.assert_not_called()
                code, body = request("1234")
                self.assertEqual(code, 200); toggle.assert_called_once(); self.assertIs(body["bluetooth"], False)
        finally:
            server.shutdown(); server.server_close(); thread.join(); m.bad_codes.clear()

class UnlockTests(unittest.TestCase):
    KEY = "ab" * 32
    PASSWORD = "s3cret pass"

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        base = Path(self.dir.name)
        self.patches = [patch.object(m, "UNLOCK_KEY_FILE", str(base / "key")),
                        patch.object(m, "UNLOCK_WINDOW_FILE", str(base / "window")),
                        patch.object(m, "HOME", str(base)),
                        patch.object(m, "wake"), patch.object(m.time, "sleep"),
                        patch.object(m.pointer, "check"), patch.object(m.subprocess, "run")]
        for item in self.patches: item.start()
        self.u = m.Unlock()
        self.typed = []
        self.u.password = lambda: self.PASSWORD
        self.u.type_with_keys = lambda password: self.typed.append(("keys", password))
        self.u.type_with_system_events = lambda password: self.typed.append(("events", password))
        self.u.wait_unlocked = lambda: False

    def tearDown(self):
        for item in self.patches: item.stop()
        self.dir.cleanup()

    def proof(self, nonce, key=None):
        return hmac.new(bytes.fromhex(key or self.KEY), nonce.encode(), "sha256").hexdigest()

    def registered(self):
        self.u.open_window(); self.u.register(self.KEY)

    def test_a_phone_can_only_register_in_the_window_the_installer_opens(self):
        with self.assertRaises(m.NotSetUp): self.u.register(self.KEY)
        self.assertFalse(self.u.ready())
        self.registered(); self.assertTrue(self.u.ready())
        self.assertEqual(os.stat(m.UNLOCK_KEY_FILE).st_mode & 0o777, 0o600)
        with self.assertRaises(m.NotSetUp): self.u.register("cd" * 32)  # the window closes after one phone
        self.assertEqual(self.u.key(), self.KEY)

    def test_the_password_is_typed_only_into_the_lock_screen(self):
        self.registered()
        with patch.object(m, "screen_locked", return_value=False):
            nonce = self.u.challenge(); self.u.unlock(nonce, self.proof(nonce))
        with patch.object(m, "screen_locked", return_value=None):
            nonce = self.u.challenge(); self.u.unlock(nonce, self.proof(nonce))
        self.assertEqual(self.typed, [])
        states = iter([True, True, False, False])  # locked, still locked before typing, then unlocked
        self.u.wait_unlocked = lambda: True
        with patch.object(m, "screen_locked", side_effect=lambda: next(states)):
            nonce = self.u.challenge(); self.u.unlock(nonce, self.proof(nonce))
        self.assertEqual(self.typed, [("keys", self.PASSWORD)])

    def test_a_proof_works_once_and_three_failures_switch_unlock_off(self):
        self.registered()
        with patch.object(m, "screen_locked", return_value=True):
            nonce = self.u.challenge()
            with self.assertRaises(m.Refused): self.u.unlock("0" * 32, self.proof("0" * 32))  # not the nonce handed out
            with self.assertRaises(m.Refused): self.u.unlock(nonce, self.proof(nonce))        # and it is used up now
            self.assertTrue(self.u.ready()); self.assertEqual(self.typed, [])
            for _ in range(3):
                nonce = self.u.challenge()
                with self.assertRaises(m.Refused): self.u.unlock(nonce, self.proof(nonce, "cd" * 32))
            self.assertFalse(self.u.ready()); self.assertEqual(self.typed, [])
            with self.assertRaises(m.NotSetUp): self.u.challenge()

    def test_a_mac_that_stays_locked_tries_both_ways_and_never_logs_the_password(self):
        self.registered()
        out = io.StringIO()
        with patch.object(m, "screen_locked", return_value=True), contextlib.redirect_stderr(out), contextlib.redirect_stdout(out):
            nonce = self.u.challenge()
            with self.assertRaises(RuntimeError): self.u.unlock(nonce, self.proof(nonce))
        self.assertEqual([kind for kind, _ in self.typed], ["keys", "events"])
        self.assertNotIn(self.PASSWORD, out.getvalue()); self.assertNotIn(self.KEY, out.getvalue())

    def test_the_second_way_passes_the_password_through_stdin_not_arguments(self):
        u = m.Unlock()
        with patch.object(m.subprocess, "run") as run:
            run.return_value.returncode = 0
            u.type_with_system_events('a"b\\c')
        self.assertNotIn('a"b', " ".join(run.call_args.args[0]))
        self.assertIn('keystroke "a\\"b\\\\c"', run.call_args.kwargs["input"])

    def test_http_wake_and_unlock_need_the_code_and_report_each_outcome(self):
        server = m.ThreadingHTTPServer(("127.0.0.1", 0), m.Handler)
        server.code = "1234"
        thread = threading.Thread(target=server.serve_forever); thread.start()
        def request(method, path, body=None, code="1234"):
            conn = http.client.HTTPConnection("127.0.0.1", server.server_port)
            conn.request(method, path, json.dumps(body) if body else None, {"X-Pair-Code": code})
            response = conn.getresponse(); result = (response.status, json.loads(response.read())); conn.close(); return result
        try:
            with patch.object(m, "unlock", self.u), patch.object(m, "screen_locked", return_value=False):
                self.assertEqual(request("POST", "/wake", code="0000")[0], 401); m.wake.assert_not_called()
                self.assertEqual(request("POST", "/wake"), (200, {"ok": True, "locked": False})); m.wake.assert_called_once()
                self.assertEqual(request("GET", "/unlock/challenge")[0], 409)
                self.assertEqual(request("POST", "/unlock/register", {"key": self.KEY})[0], 410)
                self.assertEqual(request("POST", "/unlock/register", {"key": "short"})[0], 400)
                self.u.open_window()
                self.assertEqual(request("POST", "/unlock/register", {"key": self.KEY})[0], 200)
                nonce = request("GET", "/unlock/challenge")[1]["nonce"]
                self.assertEqual(request("POST", "/unlock", {"nonce": nonce, "proof": "0" * 64})[0], 422)
                nonce = request("GET", "/unlock/challenge")[1]["nonce"]
                self.assertEqual(request("POST", "/unlock", {"nonce": nonce, "proof": self.proof(nonce)})[0], 200)
        finally:
            server.shutdown(); server.server_close(); thread.join(); m.bad_codes.clear()

class KeepAwakeTests(unittest.TestCase):
    def setUp(self):
        self.controller = m.KeepAwake()
        self.process = unittest.mock.MagicMock()
        self.process.poll.return_value = None
        self.process.wait.side_effect = m.subprocess.TimeoutExpired("caffeinate", 0.2)

    def test_enable_is_one_quiet_process_and_one_wake_even_with_repeat_commands(self):
        with patch.object(m.subprocess, "Popen", return_value=self.process) as start, patch.object(m, "wake") as wake:
            self.assertFalse(self.controller.active())
            self.assertTrue(self.controller.set(True))
            self.assertTrue(self.controller.set(True))
            start.assert_called_once_with(["/usr/bin/caffeinate", "-d", "-i", "-w", str(os.getpid())],
                                          stdout=m.subprocess.DEVNULL, stderr=m.subprocess.DEVNULL)
            wake.assert_called_once()
            self.assertTrue(self.controller.active())

    def test_disable_only_stops_owned_process_and_is_repeatable(self):
        self.controller.process = self.process
        self.process.wait.side_effect = None
        with patch.object(m.subprocess, "Popen") as start:
            self.assertFalse(self.controller.set(False))
            self.assertFalse(self.controller.set(False))
            self.process.terminate.assert_called_once()
            start.assert_not_called()
            self.assertFalse(self.controller.active())

    def test_failed_start_is_not_reported_as_active(self):
        self.process.wait.side_effect = None
        self.process.poll.return_value = 1
        with patch.object(m.subprocess, "Popen", return_value=self.process), patch.object(m, "wake") as wake:
            with self.assertRaises(RuntimeError): self.controller.set(True)
            wake.assert_not_called()
            self.assertFalse(self.controller.active())
        with patch.object(m.subprocess, "Popen", side_effect=OSError("missing")):
            with self.assertRaises(OSError): self.controller.set(True)
            self.assertFalse(self.controller.active())

    def test_dead_child_is_off_and_can_be_started_again(self):
        dead = unittest.mock.MagicMock(); dead.poll.return_value = 1
        self.controller.process = dead
        self.assertFalse(self.controller.active())
        with patch.object(m.subprocess, "Popen", return_value=self.process), patch.object(m, "wake"):
            self.assertTrue(self.controller.set(True))

    def test_cleanup_releases_assertion_and_server_exit_runs_cleanup(self):
        self.controller.process = self.process
        self.process.wait.side_effect = None
        self.controller.close(); self.controller.close()
        self.process.terminate.assert_called_once()
        with patch.object(m, "ThreadingHTTPServer") as make, patch.object(m, "pairing_code", return_value="1234"), patch.object(m.keep_awake, "close") as close:
            make.return_value.serve_forever.side_effect = KeyboardInterrupt
            with self.assertRaises(KeyboardInterrupt): m.main()
            close.assert_called_once(); make.return_value.server_close.assert_called_once()

    def test_http_explicit_commands_need_pairing_and_failures_are_errors(self):
        server = m.ThreadingHTTPServer(("127.0.0.1", 0), m.Handler); server.code = "1234"
        thread = threading.Thread(target=server.serve_forever); thread.start()
        def request(path, code="1234"):
            conn = http.client.HTTPConnection("127.0.0.1", server.server_port)
            conn.request("POST", path, headers={"X-Pair-Code": code})
            response = conn.getresponse(); result = (response.status, json.loads(response.read())); conn.close(); return result
        try:
            with patch.object(m, "keep_awake", self.controller), patch.object(m.subprocess, "Popen", return_value=self.process) as start, patch.object(m, "wake"):
                self.assertEqual(request("/keep-awake/on", "0000")[0], 401); start.assert_not_called()
                self.assertEqual(request("/keep-awake/on"), (200, {"keepAwake": True}))
                self.assertEqual(request("/keep-awake/on"), (200, {"keepAwake": True})); start.assert_called_once()
                self.process.wait.side_effect = None
                self.assertEqual(request("/keep-awake/off"), (200, {"keepAwake": False}))
                self.assertEqual(request("/keep-awake/off", "0000")[0], 401)
                self.assertEqual(request("/keep-awake/off"), (200, {"keepAwake": False}))
                with patch.object(m.subprocess, "Popen", side_effect=OSError("missing")):
                    self.assertEqual(request("/keep-awake/on")[0], 500)
        finally:
            server.shutdown(); server.server_close(); thread.join(); m.bad_codes.clear()



class DragTests(unittest.TestCase):
    def setUp(self):
        self.mouse = unittest.mock.MagicMock()
        self.d = m.Drag(self.mouse)
        self.clock = 100.0
        self.time = patch.object(m.time, 'monotonic', side_effect=lambda: self.clock)
        self.time.start()
        self.watch = patch.object(self.d, '_watch'); self.watch.start()

    def tearDown(self):
        self.d.close(); self.watch.stop(); self.time.stop()

    def test_real_left_down_dragged_movement_and_up(self):
        session = self.d.ticket()
        self.d.command('drag-start', session, 1)
        self.mouse.post.assert_called_once_with(1, self.mouse.location.return_value)
        self.d.command('drag-move', session, 2, 10, -5)
        self.mouse.move.assert_called_once_with(10, -5, dragging=True)
        self.d.command('drag-end', session, 3)
        self.assertEqual([c.args[0] for c in self.mouse.post.call_args_list], [1, 2])
        self.d.command('drag-end', session, 3)
        self.assertEqual(self.mouse.post.call_count, 2)

    def test_end_before_start_revokes_ticket_and_delayed_start_is_rejected(self):
        session = self.d.ticket(); self.d.command('drag-end', session, 3)
        with self.assertRaises(ValueError): self.d.command('drag-start', session, 1)
        self.mouse.post.assert_not_called()

    def test_restart_and_old_tickets_cannot_press_mouse(self):
        session = self.d.ticket()
        fresh = m.Drag(self.mouse)
        with self.assertRaises(ValueError): fresh.command('drag-start', session, 1)
        self.clock += m.DRAG_TICKET_SECONDS
        with self.assertRaises(ValueError): self.d.command('drag-start', session, 1)
        self.mouse.post.assert_not_called()

    def test_expired_drag_releases_and_cannot_be_restarted_or_moved(self):
        session = self.d.ticket(); self.d.command('drag-start', session, 1)
        self.clock += m.DRAG_LEASE_SECONDS
        self.d._expire()
        self.assertIsNone(self.d.session)
        with self.assertRaises(ValueError): self.d.command('drag-move', session, 2, 5, 0)
        with self.assertRaises(ValueError): self.d.command('drag-start', session, 1)
        self.assertEqual([c.args[0] for c in self.mouse.post.call_args_list], [1, 2])
        self.mouse.move.assert_not_called()

    def test_renewal_keeps_a_paused_selection_held_and_out_of_order_moves_are_rejected(self):
        session = self.d.ticket(); self.d.command('drag-start', session, 1)
        self.clock += 2; self.d.command('drag-keep', session, 3)
        self.clock += 1; self.d._expire(); self.assertEqual(self.d.session, session)
        with self.assertRaises(ValueError): self.d.command('drag-move', session, 2, 9, 9)
        self.mouse.move.assert_not_called(); self.d.command('drag-end', session, 1)
        self.assertIsNone(self.d.session)

    def test_old_session_end_cannot_release_another_selection(self):
        old = self.d.ticket(); self.d.command('drag-start', old, 1); self.d.command('drag-end', old, 2)
        current = self.d.ticket(); self.d.command('drag-start', current, 1)
        self.d.command('drag-end', old, 20); self.assertEqual(self.d.session, current)

    def test_failed_drag_move_and_shutdown_release_the_mouse(self):
        session = self.d.ticket(); self.d.command('drag-start', session, 1)
        self.mouse.move.side_effect = RuntimeError('failed')
        with self.assertRaises(RuntimeError): self.d.command('drag-move', session, 2, 10, 0)
        self.assertIsNone(self.d.session)
        session = self.d.ticket(); self.d.command('drag-start', session, 1); self.d.close()
        self.assertIsNone(self.d.session)
        self.assertEqual([c.args[0] for c in self.mouse.post.call_args_list], [1, 2, 1, 2])

    def test_invalid_payloads_are_rejected(self):
        valid = {'session': 'a' * 32, 'seq': 1}
        self.assertEqual(m.drag_payload(valid), ('a' * 32, 1, 0, 0))
        for data in [dict(valid, seq=True), dict(valid, seq=0), dict(valid, session='x'), dict(valid, extra=1), []]:
            with self.assertRaises(ValueError): m.drag_payload(data)
        for data in [dict(valid, dx=0), dict(valid, dx=float('nan'), dy=1), dict(valid, dx=2049, dy=0)]:
            with self.assertRaises(ValueError): m.drag_payload(data, True)

    def test_http_ticket_and_drag_require_pairing_and_end_invalidates_delayed_start(self):
        server = m.ThreadingHTTPServer(('127.0.0.1', 0), m.Handler); server.code = '1234'
        thread = threading.Thread(target=server.serve_forever); thread.start()
        def request(path, body=None, code='1234', method='POST'):
            conn = http.client.HTTPConnection('127.0.0.1', server.server_port)
            conn.request(method, path, json.dumps(body) if body else None, {'X-Pair-Code': code})
            response = conn.getresponse(); result = (response.status, json.loads(response.read())); conn.close(); return result
        try:
            with patch.object(m, 'drag', self.d):
                self.assertEqual(request('/pointer/drag-session', code='0000', method='GET')[0], 401)
                self.assertEqual(request('/pointer/drag-start', {'session': 'a'*32, 'seq': 1}, code='0000')[0], 401)
                session = request('/pointer/drag-session', method='GET')[1]['session']
                self.assertEqual(request('/pointer/drag-start', {'session':session, 'seq':1}), (200, {'ok':True}))
                self.assertEqual(request('/pointer/drag-move', {'session':session, 'seq':2, 'dx':4, 'dy':2})[0], 200)
                self.assertEqual(request('/pointer/drag-move', {'session':session, 'seq':3, 'dx':4000, 'dy':0})[0], 400)
                self.assertEqual(request('/pointer/drag-end', {'session':session, 'seq':4})[0], 200)
                self.assertEqual(request('/pointer/drag-start', {'session':session, 'seq':1})[0], 409)
                self.assertIsNone(self.d.session)
        finally:
            server.shutdown(); server.server_close(); thread.join(); m.bad_codes.clear()

    def test_failed_mouse_up_keeps_a_watchdog_until_release_succeeds(self):
        session = self.d.ticket(); self.d.command('drag-start', session, 1)
        with patch.object(self.mouse, 'post', side_effect=RuntimeError('temporary event failure')), patch.object(self.d, '_watch') as watch:
            with self.assertRaises(RuntimeError): self.d.command('drag-end', session, 2)
            self.assertEqual(self.d.session, session); watch.assert_called_with(0.5)
        self.clock += m.DRAG_LEASE_SECONDS
        self.d._expire(); self.assertIsNone(self.d.session)

    def test_drag_movement_posts_a_left_dragged_event_and_clamps_to_screen(self):
        mouse = m.Pointer.__new__(m.Pointer); mouse.app = unittest.mock.MagicMock()
        def displays(_, ids, count):
            ids[0] = 1; count._obj.value = 1; return 0
        mouse.app.CGGetActiveDisplayList.side_effect = displays
        mouse.app.CGDisplayBounds.return_value = m.Rect(m.Point(0,0), m.Size(100,100))
        with patch.object(mouse, 'check'), patch.object(mouse, 'location', return_value=m.Point(90,90)), patch.object(mouse, 'post') as post:
            mouse.move(20, -10, dragging=True)
            self.assertEqual(post.call_args.args[0], 6)
            self.assertEqual((post.call_args.args[1].x, post.call_args.args[1].y), (99, 80))

    def test_mouse_and_scroll_events_carry_no_leftover_modifier_keys(self):
        mouse = m.Pointer.__new__(m.Pointer); mouse.app = unittest.mock.MagicMock()
        with patch.object(m.keys, 'cf', unittest.mock.MagicMock()), patch.object(mouse, 'check'):
            mouse.post(1, m.Point(1, 1))
            event = mouse.app.CGEventCreateMouseEvent.return_value
            mouse.app.CGEventSetFlags.assert_called_once_with(event, 0)
            mouse.scroll(0, 5)
            mouse.app.CGEventSetFlags.assert_called_with(mouse.app.CGEventCreateScrollWheelEvent2.return_value, 0)




class FileTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(); self.addCleanup(self.dir.cleanup)
        self.folder = os.path.join(self.dir.name, "Desktop", "remote-media")
        patcher = patch.object(m, "FILES_DIR", self.folder); patcher.start(); self.addCleanup(patcher.stop)

    def files(self):
        return sorted(os.listdir(self.folder)) if os.path.isdir(self.folder) else []

    def test_a_name_without_an_extension_gets_one_from_the_files_first_bytes(self):
        jpeg, heic = b"\xff\xd8\xff\xe1 Exif", b"\x00\x00\x00\x18ftypheic...."
        for raw, body, want in [("image-35204", jpeg, "image-35204.jpg"), ("image-1", b"\x89PNG\r\n\x1a\n..", "image-1.png"),
                                ("clip", b"\x00\x00\x00\x18ftypisom....", "clip.mp4"), ("pic", heic, "pic.heic"),
                                ("pic", b"RIFF....WEBPVP8 ", "pic.webp"), ("notes", b"just some text", "notes"),
                                ("photo.jpeg", jpeg, "photo.jpeg"), ("odd.bin", jpeg, "odd.bin"), ("tiny", b"", "tiny")]:
            self.assertEqual(m.receive_file(iter([body[:3], body[3:]]), raw), want)
        self.assertEqual(m.receive_file(iter([jpeg]), "image-35204"), "image-35204 2.jpg")

    def test_names_keep_only_the_files_own_name(self):
        for raw, want in [("photo.jpg", "photo.jpg"), ("../../etc/passwd", "passwd"), ("..%2F..%2F.ssh%2Fid", "id"),
                          ("C:\\Users\\a\\b.txt", "b.txt"), (".bashrc", "bashrc"), ("..", "file"), ("", "file"),
                          ("a\x00b\n.txt", "ab.txt"), ("%E0%A4%AB%E0%A4%BC%E0%A4%BE%E0%A4%87%E0%A4%B2.pdf", "फ़ाइल.pdf"),
                          ("/", "file"), ("12:30 notes.txt", "12-30 notes.txt")]:
            self.assertEqual(m.safe_file_name(raw), want, raw)
        long = m.safe_file_name("x" * 400 + ".mp4")
        self.assertTrue(long.endswith(".mp4") and len(long.encode()) <= m.FILE_NAME_BYTES)

    def test_saved_inside_folder_and_never_overwrites(self):
        self.assertEqual(m.receive_file([b"one"], "../a.txt", 3), "a.txt")
        self.assertEqual(m.receive_file([b"two"], "a.txt", 3), "a 2.txt")
        self.assertEqual(m.receive_file([b"three"], "a.txt", 5), "a 3.txt")
        self.assertEqual(self.files(), ["a 2.txt", "a 3.txt", "a.txt"])
        with open(os.path.join(self.folder, "a.txt"), "rb") as f: self.assertEqual(f.read(), b"one")
        self.assertEqual(os.listdir(self.dir.name), ["Desktop"])

    def test_broken_transfer_leaves_no_file(self):
        with self.assertRaises(ConnectionError):
            m.receive_file(m.sized_body(io.BytesIO(b"half"), 10), "big.mov", 10)
        self.assertEqual(self.files(), [])

    def test_refuses_a_file_that_does_not_fit(self):
        with patch.object(m.shutil, "disk_usage", return_value=unittest.mock.Mock(free=m.FILE_SPARE_BYTES + 9)):
            with self.assertRaises(m.NoSpace): m.receive_file([b"x" * 10], "a.bin", 10)
            self.assertEqual(m.receive_file([b"x" * 9], "a.bin", 9), "a.bin")
        self.assertEqual(self.files(), ["a.bin"])

    def test_leftover_part_files_are_cleared_once(self):
        os.makedirs(self.folder)
        stale = os.path.join(self.folder, "." + "ab" * 8 + ".part"); open(stale, "w").close()
        keep = os.path.join(self.folder, ".mine.part"); open(keep, "w").close()
        m.receive_file([b"x"], "n.txt", 1)
        self.assertEqual(self.files(), [".mine.part", "n.txt"])

    def test_http_upload_auth_sizes_and_status(self):
        server = m.ThreadingHTTPServer(("127.0.0.1", 0), m.Handler); server.code = "1234"
        thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start()
        def send(body, name, code="1234", chunked=False):
            conn = http.client.HTTPConnection("127.0.0.1", server.server_address[1], timeout=5)
            headers = {"X-Pair-Code": code, "X-File-Name": name}
            if chunked:
                conn.request("POST", "/files/upload", body=iter([body[:3], body[3:]]), headers=headers, encode_chunked=True)
            else:
                conn.request("POST", "/files/upload", body=body, headers=headers)
            response = conn.getresponse(); data = json.loads(response.read()); conn.close()
            return response.status, data
        try:
            with patch.object(m, "bad_codes", {}), contextlib.redirect_stdout(io.StringIO()) as log:
                self.assertEqual(send(b"hello world", "note%20one.txt"), (200, {"ok": True, "name": "note one.txt"}))
                self.assertEqual(send(b"", "empty.txt"), (200, {"ok": True, "name": "empty.txt"}))
                self.assertEqual(send(b"chunked body", "c.bin", chunked=True), (200, {"ok": True, "name": "c.bin"}))
                self.assertEqual(send(b"secret", "x.txt", code="0000")[0], 401)
                with patch.object(m.shutil, "disk_usage", return_value=unittest.mock.Mock(free=0)):
                    self.assertEqual(send(b"abc", "full.txt")[0], 507)
                with patch.object(m, "receive_file", side_effect=PermissionError(1, "Operation not permitted")), contextlib.redirect_stderr(io.StringIO()):
                    self.assertEqual(send(b"abc", "denied.txt")[0], 403)
            self.assertEqual(self.files(), ["c.bin", "empty.txt", "note one.txt"])
            with open(os.path.join(self.folder, "c.bin"), "rb") as f: self.assertEqual(f.read(), b"chunked body")
            self.assertNotIn("note", log.getvalue())
            self.assertIn("11 bytes", log.getvalue())
        finally:
            server.shutdown(); server.server_close(); thread.join()

    def test_status_offers_files(self):
        with patch.object(m, "read_volume", return_value=(50, False)), patch.object(m, "computer_name", return_value="Mac"), \
             patch.object(m.brightness, "read", return_value=50), patch.object(m.keys, "allowed", return_value=True), \
             patch.object(m.bluetooth, "read", return_value=True), patch.object(m, "screen_locked", return_value=False), \
             patch.object(m.unlock, "ready", return_value=False):
            self.assertIs(m.status()["files"], True)


class DiscoveryTests(unittest.TestCase):
    def library(self):
        lib = unittest.mock.MagicMock()
        def register(ref, *args):
            m.ctypes.cast(ref, m.ctypes.POINTER(m.ctypes.c_void_p))[0] = 123
            return 0
        lib.DNSServiceRegister.side_effect = register
        lib.DNSServiceRefSockFD.return_value = 7
        return lib

    def test_announcement_only_has_name_port_version_and_cleanup_once(self):
        lib = self.library()
        with patch.object(m.ctypes, "CDLL", return_value=lib), patch.object(m.threading, "Thread"):
            d = m.Discovery(); d.start("Mohit's Mac", 9012)
            args = lib.DNSServiceRegister.call_args.args
            self.assertEqual(args[3:8], (b"Mohit's Mac", b"_macremote._tcp", b"local.", None, m.socket.htons(9012)))
            self.assertEqual(args[8:10], (4, b"\x03v=1"))
            self.assertNotIn(b"code", args[9])
            d.close(); d.close()
            lib.DNSServiceRefDeallocate.assert_called_once()

    def test_registration_failure_is_nonfatal_and_releases(self):
        lib = self.library(); lib.DNSServiceRegister.side_effect = None
        lib.DNSServiceRegister.return_value = -1
        with patch.object(m.ctypes, "CDLL", return_value=lib), patch("sys.stdout", new_callable=io.StringIO) as log:
            d = m.Discovery()
            with patch.object(m.subprocess, "Popen", side_effect=OSError("no tool")):
                d.start("Mac", 8765)
            d.close()
            self.assertIsNone(d.worker)
            self.assertIn("manual connection still works", log.getvalue())

    def test_missing_old_library_file_uses_the_system_library(self):
        lib = self.library()
        def load(path):
            if path != "/usr/lib/libSystem.B.dylib":
                raise OSError("no such file")
            return lib
        with patch.object(m.ctypes, "CDLL", side_effect=load), patch.object(m.threading, "Thread"):
            d = m.Discovery(); d.start("Mac", 8765)
            lib.DNSServiceRegister.assert_called_once()
            d.close()

    def test_no_library_falls_back_to_owned_dns_sd_tool_and_stops_it(self):
        with patch.object(m.ctypes, "CDLL", side_effect=OSError("no such file")), \
             patch.object(m.subprocess, "Popen") as popen, patch("sys.stdout", new_callable=io.StringIO):
            d = m.Discovery(); d.start("Mohit's Mac", 9012)
            self.assertEqual(popen.call_args.args[0], ["/usr/bin/dns-sd", "-R", "Mohit's Mac", "_macremote._tcp",
                                                       "local.", "9012", "v=1"])
            d.close(); d.close()
            popen.return_value.terminate.assert_called_once()

    def test_bonjour_socket_failure_releases_registration_without_stopping_control(self):
        lib = self.library(); lib.DNSServiceRefSockFD.return_value = -1
        with patch.object(m.ctypes, "CDLL", return_value=lib), patch("sys.stdout", new_callable=io.StringIO):
            d = m.Discovery()
            with patch.object(m.subprocess, "Popen"):
                d.start("Mac", 8765)
            d.close()
            lib.DNSServiceRefDeallocate.assert_called_once()

    def test_worker_failure_releases_owned_registration(self):
        lib = self.library(); lib.DNSServiceProcessResult.return_value = -1
        with patch.object(m.ctypes, "CDLL", return_value=lib), patch.object(m.threading, "Thread"), \
             patch.object(m.select, "select", return_value=([7], [], [])), patch("sys.stdout", new_callable=io.StringIO):
            d = m.Discovery(); d.start("Mac", 8765); d._run(7); d.close()
            self.assertTrue(d.stopped.is_set())
            lib.DNSServiceRefDeallocate.assert_called_once()

    def test_multibyte_name_is_valid_and_bounded(self):
        lib = self.library()
        with patch.object(m.ctypes, "CDLL", return_value=lib), patch.object(m.threading, "Thread"):
            d = m.Discovery(); d.start("界" * 50, 8765)
            label = lib.DNSServiceRegister.call_args.args[3]
            self.assertLessEqual(len(label), 63); label.decode("utf-8")
            d.close()


if __name__ == "__main__": unittest.main()
