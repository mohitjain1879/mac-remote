import http.client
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

if __name__ == "__main__": unittest.main()
