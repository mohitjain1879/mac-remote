# Keep the Mac and its screen awake

## Behavior

- Add a keep-awake icon immediately next to Wake/Unlock on the main screen and touchpad.
- Tap once to enable; the icon becomes green. Tap again to disable; it returns to grey.
- Keep both the Mac and its screen awake, as chosen. If the display is already dark but the helper is reachable, wake it once when enabling.
- The Mac maintains keep-awake locally. Closing the phone app, losing the phone connection, or changing screens does not stop it. No repeated phone commands or simulated keyboard/mouse activity are needed.
- Disabling releases only Mac Remote's keep-awake request; normal sleep settings resume. Other apps may still prevent sleep.
- Keep-awake does not unlock the Mac or bypass its password. It is not a promise to prevent lid-close sleep, manual sleep, shutdown, or low-battery protection.
- Start off after a helper restart or Mac reboot rather than silently restoring an indefinite battery-consuming setting.

## Lightest practical approach

Use macOS's built-in `caffeinate` to hold idle-system and idle-display sleep-prevention assertions. It waits for events rather than running a periodic activity loop, requires no extra package, and does not change the Mac's permanent power settings.

The control's own overhead should be small, but zero extra battery drain is impossible: an awake Mac and lit screen consume more power than a sleeping Mac. Actual battery impact must be checked on the user's Mac.

Sources: [Apple's caffeinate manual](https://github.com/apple-oss-distributions/PowerManagement/blob/main/caffeinate/caffeinate.8), [Apple's implementation](https://github.com/apple-oss-distributions/PowerManagement/blob/main/caffeinate/caffeinate.c).

## Implementation order

1. Add a Mac-side controller that owns exactly one keep-awake process, supports explicit enable/disable, and reports whether it is running. Repeated enable or disable requests are harmless. Clean up when the helper exits; bind the child to the helper's lifetime so a crash cannot leave it running indefinitely.
2. Add authenticated enable/disable commands and expose keep-awake state in status. Return an error if starting fails, rather than claiming success.
3. Add a shared keep-awake button on both screens. Provide immediate tap feedback, reconcile with the Mac's confirmed state, prevent duplicate taps during a request, and explain failures. An older helper must show an update message rather than pretend to enable it.
4. Tighten the top icon grouping without shrinking 44-pixel touch targets. Separate title/status spacing from icon spacing; check narrow phones, long Mac names, and the Retry state for clipping.
5. Update both README guides with usage, battery implications, restart behavior, limits, and how to stop keep-awake from the Mac if the phone is unavailable. Package a new helper zip and explain that the updated phone app must be installed.

## Technical details

- Run `/usr/bin/caffeinate -d -i -w <helper-pid>` while enabled. Use the existing short `caffeinate -u` wake command only once when enabling, not periodically.
- Use explicit `POST /keep-awake/on` and `POST /keep-awake/off`, protected by the existing pairing-code check. Do not retry a generic toggle that might reverse the user's intent.
- Add optional boolean `keepAwake` to the status contract; missing means unsupported. The Mac is the source of truth, not phone storage.
- Reuse the existing status refresh on each screen for display state; add no keep-awake heartbeat or extra polling schedule.
- Own and terminate only the process created for this feature, never every `caffeinate` process on the Mac.

## Verification

- Mac tests: one process on enable, repeated enable creates no duplicates, disable stops only the owned process, repeated disable is harmless, failed starts are reported, dead processes show off, lifetime cleanup works, and commands require pairing authentication.
- Phone tests: explicit on/off intent and compatibility handling.
- Quick view: green/grey state, command requests, failure feedback, state after reopening or switching screens, older-helper behavior, and compact headers at phone and tablet sizes.
- Real Mac check: use `pmset -g assertions` and an idle period longer than the normal timeout to verify system/display assertions while enabled and their release when disabled. Confirm that closing the phone app does not end keep-awake. Real screen behavior and battery impact cannot be proven in Quick view.
