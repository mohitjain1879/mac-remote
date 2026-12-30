# Wake and unlock the Mac from the phone

## What the web says

- **Waking the screen is possible.** A sleeping screen ignores the key presses the helper sends today (arrows, Enter from the phone keyboard). macOS has its own built-in command for "a person just touched the Mac", which lights the screen up and shows the lock screen. Other remote tools use exactly this.
- **The phone's fingerprint cannot stand in for the Mac's fingerprint key.** Touch ID only trusts the Mac's own sensor. What apps like DroidID and Nightdesk do instead: the phone checks your fingerprint, and then the Mac's password is typed into the lock screen for you. That is what we can build.
- **One limit we cannot remove:** if the MacBook is in deep sleep (lid closed, or on battery for a long time), it switches Wi-Fi off and the phone cannot reach it at all. Screen-off and locked after 10 minutes, which is your case, normally stays reachable, more reliably when plugged in.

## What you will get

1. **A Wake icon** at the top of the main screen and of the touchpad. Tap it and the Mac's screen lights up.
2. **Unlock with the phone's fingerprint.** If the Mac is locked, the same tap asks for your fingerprint on the phone, then the Mac wakes, your password is typed into the lock screen and Return is pressed. The icon shows a closed padlock while the Mac is locked.
3. If fingerprint unlock is not set up, the icon only wakes the screen and you can type the password with the phone keyboard as today.

## One-time setup on the Mac

- Run the installer again with one extra word (`bash mac-app/install.sh --unlock`). Terminal asks for your Mac password once and saves it in the Mac's own Keychain, the same safe place macOS keeps Wi-Fi passwords.
- For the next two minutes the phone app can register itself: tap "Set up fingerprint unlock" in the app's Settings and touch the sensor.
- A matching "forget" command removes the saved password and the phone's registration.

## Safety, in plain words

- Your Mac password never leaves the Mac and is never sent over Wi-Fi, never logged.
- The 4-digit code alone cannot unlock the Mac. Unlocking needs a secret kept on the phone that only opens with your fingerprint.
- The password is typed only when the Mac confirms it is showing the lock screen, so it can never land in a chat or a document.
- Anyone whose fingerprint is saved on your phone could unlock the Mac. Three failed unlocks switch the feature off until you run the setup again.

## Steps

1. Mac helper: wake command, "is the Mac locked" in its status, saved-password setup and forget, registration window, unlock.
2. Phone app: Wake/padlock icon in both headers, fingerprint prompt, setup row in Settings, clear messages (not set up, Mac asleep and unreachable, wrong fingerprint).
3. Tests for the unlock rules (locked-only typing, registration window, three-failure switch-off, no password in logs).
4. README and Mac README updated; new helper zip (v12); a new phone app install is needed because fingerprint is a new phone feature.

## What only your Mac can confirm

- That macOS accepts typed keys on the lock screen from the helper. Other apps do this with the same Accessibility permission the helper already has; if it is refused, the fallback is the System Events route, which may show one more Allow prompt.
- That your Mac stays reachable over Wi-Fi after its 10-minute lock, on battery and plugged in.
- The fingerprint prompt cannot be tested in the preview, only on your phone.

## Technical details

- Wake: `caffeinate -u -t 2` (ships with macOS), route `POST /wake`; no Accessibility needed.
- Locked state: `CGSessionCopyCurrentDictionary` key `CGSSessionScreenIsLocked` via ctypes; reported as `locked` and `unlock` (set up or not) in `/status`, mirrored in `expo/lib/remote.ts`.
- Password: `security add-generic-password` / `find-generic-password -w` in the login keychain, service "Mac Remote unlock". Read only at unlock time, kept out of argv where possible, never printed.
- Phone secret: 32 random bytes in `expo-secure-store` with `requireAuthentication`, prompt through `expo-local-authentication`; sent once to `POST /unlock/register` during the two-minute window opened by `install.sh --unlock`; the Mac stores only this key in `~/.mac-remote` (mode 600).
- Unlock: `GET /unlock/challenge` returns a single-use nonce valid 30 s; `POST /unlock` carries HMAC-SHA256(key, nonce), compared with `hmac.compare_digest`. On success: wake, wait for the lock screen, type via the existing `Keys.type_text`, press Return, then report whether `locked` turned false.
- Unlock runs outside the pointer queue and is never retried automatically.
- New packages: `expo-local-authentication`, `expo-secure-store` (USE_BIOMETRIC permission), so the APK must be rebuilt.
- AGENTS.md and memory get the new rules after the build.
