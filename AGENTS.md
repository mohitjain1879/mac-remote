# Project rules

- The phone app lives in `expo/` (Expo Router). It talks straight to the Mac helper over plain http on the local network; there is no backend. Why: the user chose same-Wi-Fi control with nothing online.
- The Mac helper lives in `mac-app/` and uses only Python's standard library and tools that ship with macOS. Why: the user must not need to install anything beyond Apple's Command Line Tools.
- After changing anything in `mac-app/`, rebuild the zip in the user's Files as a new version. Why: that zip is how the helper reaches the Mac.
- The helper's routes and JSON shape are mirrored by `expo/lib/remote.ts` and `expo/lib/mac.ts`; change both sides together.
- The phone's hardware volume buttons reach the app through `expo/plugins/phone-volume-keys.js`, which patches Android's MainActivity to emit a device event that `expo/lib/volumeKeys.ts` listens for. Why: no package needed, and the phone's own volume stays untouched.
- Media keys are real key presses posted by the helper (CGEvent), which macOS allows only with Accessibility access; the helper reports that as `keys` in its status so the app can say so. Why: left/space/right must reach whichever app is in front.
- Pointer commands use authenticated lightweight acknowledgements and an ordered, bounded phone queue that coalesces movement but never retries clicks. Why: cursor traffic must stay responsive without repeating a click or querying volume for every movement.
- Typed text travels through the same ordered pointer queue as clicks and is never written to the helper's log or notifications. Why: keystrokes must not reorder, repeat or leak.
- Two-finger scrolling is sent as pixel scroll-wheel events through the pointer queue, coalesced like movement; three-finger swipes are Ctrl with an arrow key, one per touch. Why: macOS has no public event for trackpad swipes, and those are its own Mission Control shortcuts.
- Pinch zoom is sent as Cmd with = and - key presses, one per pinch step. Why: macOS has no public magnify event, and those shortcuts work in most apps.
- The helper both reads and switches Bluetooth through `Mac Remote.app`, which `install.sh` compiles from `mac-app/bluetooth.m` with the Command Line Tools and opens with `open`; reads run on a background thread with a short cache and reach the app as `bluetooth` in the status. The python child process (`--bluetooth`) is only the fallback when the app is missing. Why: macOS grants Bluetooth access only to an app with a usage description, and tells python3 started at login "off" whatever the real state is.
- Waking is `caffeinate -u`, not a key press; unlocking types the Mac password only while macOS reports the lock screen, reading it from the login Keychain at that moment. The phone proves itself with an HMAC over a single-use nonce using a key kept behind its fingerprint (`expo/lib/unlock.ts`, `expo/lib/hmac.ts`). Why: a sleeping screen ignores posted keys, and neither the password nor a replayable request may cross the network or reach the log.
- A phone can register its unlock key only in the two-minute window `install.sh --unlock` opens, and three failed unlocks delete the key. Why: the 4-digit code alone must never be enough to unlock the Mac.

- Keep-awake uses one owned `caffeinate -d -i -w <helper-pid>` child, explicit authenticated on/off commands, and Mac-reported state; it starts off on restart. Why: no activity loop or phone heartbeat, no orphan assertions, and no duplicate-toggle ambiguity.

- Held-button drags use single-use Mac-issued tickets, ordered session commands, an expiring lease and an independent end on phone cleanup; never replay starts. Why: dropped or delayed Wi-Fi traffic must not leave or restart a held mouse button.
