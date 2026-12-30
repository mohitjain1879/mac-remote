# Mac pointer controls

## What changes

Keep the existing home controls and same-Wi-Fi pairing. Add:

1. A **Full screen** icon beside the Media heading. It sends a real left-button double click at the Mac cursor’s current position. This avoids narrowing the existing three media keys or adding another row, so the home screen still fits your OnePlus 13R without scrolling.
2. A **Touchpad** icon immediately to the left of the Settings gear. It opens a separate screen with a large touch surface and a Back control.

The full-screen action depends on the player: place the Mac cursor over the video first, using the touchpad if needed. A double click can enter or exit full screen in players that support that gesture; it is not a universal macOS full-screen command.

## Touchpad behaviour

- Slide one finger to move the Mac cursor relative to its current position. Lifting and placing your finger again lets you continue moving it.
- Tap once for a left click.
- Tap twice quickly for a proper double click.
- Hold still for about half a second for a right click.
- Movement cancels click recognition, and a long hold does not also send a left click.
- Provide compact instructions and accessible click controls so the gestures are discoverable and clicks do not depend solely on gestures.
- Show connection status and Retry if the Mac cannot be reached, without adding debug logs to the phone.
- Keep the physical phone volume buttons controlling the Mac while either control screen is open. Suspend inactive-screen polling and listeners to avoid duplicate commands.

## Mac helper

The current helper supports keyboard media actions but has no mouse actions. Add mouse movement, left click, double click and right click using macOS mouse events and Python’s standard library. Reuse the existing pairing checks and Accessibility permission.

Keep the existing volume, brightness and keyboard actions unchanged. Report pointer failures on the Mac. Update the setup guide to explain the new controls and remind you to restart the helper after changing Accessibility permissions.

Deliver a newly versioned helper zip in Files. Installing it again preserves the address, pairing code and start-at-login setup. The phone app also needs a fresh install for the new screen and buttons.

## Implementation order

1. Add and test the Mac mouse-event functions and authenticated pointer actions.
2. Extend the phone’s helper client with matching pointer commands and lightweight acknowledgements.
3. Add the two home icons without increasing the page’s height.
4. Add the touchpad screen and mutually exclusive movement, tap, double-tap and hold gestures.
5. Check the layout, gesture requests, connection recovery and existing controls, then package the helper and update the guide.

## Technical details

- Use CoreGraphics mouse events via `ctypes`, preserving the cursor’s current position for clicks and setting the click-count field correctly for double clicks.
- Clamp movement to the active display bounds, including negative coordinates in multi-display layouts.
- Add a bounded JSON movement payload and lightweight pointer responses. Do not run the existing volume/status queries on every finger movement.
- Accumulate movement deltas and send them through one ordered, bounded queue. Flush preceding movement before clicks, never replay timed-out clicks, and clear unsent movement when the app backgrounds or leaves the touchpad.
- Use the installed Gesture Handler 3 gesture hooks. Make double tap take precedence over single tap, and make hold and movement mutually exclusive with taps.
- Keep pointer protocol types and gesture timing rules in small testable modules. Add tests for delta batching/order, tap versus double tap, hold cancellation, pointer bounds, mouse event sequences and pairing enforcement.
- Add the screen under `expo/app/`; use the existing dark theme and safe-area conventions. No online service or new account is required.

## Verification and limits

Check Quick view at the OnePlus-sized layout and a smaller phone size, including the permission reminder. Exercise the new actions against a simulated helper and run the relevant phone and Python tests and type checks. Check the simulator where available for gesture behaviour.

The sandbox cannot operate your physical Mac. Final verification on your Mac is: restart the updated helper, move the cursor, single-click, double-click, right-click, and toggle a video’s full screen twice. Existing Accessibility approval should still be used; if macOS refuses the updated helper, allow it and restart it again.
