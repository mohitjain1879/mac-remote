# Diagnose the Mac media keys

## What changes

- Keep the phone app unchanged: no debug panel, extra messages or new controls.
- Make the Mac helper record every media request in `~/.mac-remote/helper.log`: which key was requested, whether Accessibility is trusted, whether the keyboard event could be created and posted, and any macOS/Python error.
- When a media key cannot be sent, show a short error on the Mac with the reason and the log location. Successful taps stay silent.
- Add a Mac-only media-key test to the helper so we can test left arrow, space and right arrow without involving the phone or Wi-Fi.
- Update the setup guide and deliver the helper as a new zip version.

## How this finds the cause

The current helper hides the useful evidence: media-action exceptions are written only to its log, a missing Accessibility permission returns silently, and the phone still receives a successful response after an action exception. The first step is therefore to observe a real tap, not to assume which part is broken.

1. Install the updated helper on the Mac.
2. Start `tail -f ~/.mac-remote/helper.log` in Terminal.
3. Tap Rewind once on the phone and read the new log entry:
   - No entry means the tap did not reach this helper.
   - An Accessibility failure identifies the permission/process problem.
   - An event-creation or posting failure identifies the macOS key-injection problem.
   - A successful post means the Mac sent the key; the next thing to check is which app has focus and whether that app responds to the arrow/space key.
4. Run the Mac-only test. If that also fails, the problem is entirely on the Mac; if it works, we investigate the phone-to-helper path.

## Technical details

- Change `mac-helper/macremote.py`, `mac-helper/README.md` and the packaged helper download only; leave `expo/` untouched.
- Use the existing standard-library/ctypes implementation, with no new Mac dependencies.
- Keep the current pairing, volume, brightness, auto-start and phone response behaviour intact; diagnostics must not make a media failure look like a network failure in the app.
- Rebuild the helper zip in Files as a new version after the changes.

## Verification

- Check the Python helper compiles and the diagnostic command handles permission and event failures without crashing the server.
- I cannot exercise real macOS Accessibility or keyboard delivery from here. The remaining check is to run the updated helper and Mac-only test on your Mac, then use the resulting log/error to choose the actual fix.
