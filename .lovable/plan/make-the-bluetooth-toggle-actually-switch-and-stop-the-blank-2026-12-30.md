# Make the Bluetooth toggle actually switch, and stop the blank window

## What you'll get

- Tapping the Bluetooth icon in the app switches your Mac's Bluetooth on and off, or the Mac tells you in plain words why it couldn't.
- No more empty Script Editor window when a Mac-side message appears.
- Nothing changes on your phone: same address, same 4-digit code, same start-at-login setup.

## What we know so far

- You ran the switch command yourself in Terminal with `off`: Bluetooth turned off, the helper printed `0`, exit `0`. So the switch code itself works.
- The app's tap goes through the helper that starts at login. That one asked macOS to change Bluetooth and macOS left it unchanged, which is the "macOS did not switch Bluetooth" message you saw.
- The blank window is the notification's **Show** button. The message is posted through Script Editor, so Show opens Script Editor with nothing to show.

## The plan

### 1. One 10-second check on your Mac

You only tested turning Bluetooth *off*. Run the other direction:

```
/usr/bin/python3 ~/.mac-remote/macremote.py --bluetooth on; echo "exit=$?"
```

- Bluetooth turns on: the switch code is fine, and the problem is the helper that starts at login.
- Nothing changes: the switch itself can't turn Bluetooth on, and we change how the helper does it.

This decides which fix below applies. I'll ask you for the output before shipping.

### 2. Make the switch itself trustworthy

Right now the helper fires the switch, waits 1.5 seconds, and gives up if the state hasn't moved. It also throws away the answer macOS gives back. It will:

- keep the value macOS returns from the switch call and write it to the log,
- wait up to about 4 seconds and check again before calling it a failure,
- let the request finish being delivered before the helper's short-lived helper process exits,
- write one clear line to `~/.mac-remote/helper.log` every time: what it asked for, what macOS answered, what the state was afterwards.

### 3. Remove the blank window

Mac-side messages will no longer be posted through Script Editor. They'll be written to the helper's log and shown as a small message that dismisses itself, with no **Show** button to open anything.

### 4. Fix the login-started helper

If step 1 shows the switch works from Terminal but not from the app, the helper that starts at login is running in a context macOS won't let touch Bluetooth. The fix is to give that helper's `python3` Bluetooth access, and the helper will open the exact Settings pane for you when it's needed.

### 5. Ship it

New helper zip in your Files, same install command, same address and code. The phone app is not rebuilt.

## Technical details

- `bluetooth_child()` in `mac-helper/macremote.py`: capture the `IOBluetoothPreferenceSetControllerPowerState` return value, extend the read-back window from 1.5s to ~4s, and run a short CoreFoundation run loop after the set so the request is delivered before the process exits.
- `Bluetooth.toggle()`: re-check the state once more before raising, and raise a message that names what macOS returned instead of "macOS did not switch Bluetooth".
- `notify_media_failure()`: replace `osascript -e 'display notification ...'` (whose Show button opens Script Editor) with a self-dismissing `display alert ... giving up after 4`, plus the log line.
- `Bluetooth.read()` keeps its 4-second cache and its short-lived child process, so a refused Bluetooth access still cannot take the server down.
- `mac-helper/test_pointer.py`: update `BluetoothTests` for the new return values and the longer wait; add a case where macOS refuses the switch.
- No changes to `expo/`: the icon already reflects the state the helper reports.
