# Mac Remote: volume and brightness from your Android phone

## What you get

1. **An Android app** with one screen:
   - Volume: big Up, Down and Mute buttons, plus the current volume level.
   - Brightness: Up and Down buttons for the MacBook's built-in screen.
   - A small status dot showing whether the Mac is connected.
2. **A small Mac helper** you set up once. It runs quietly in the background, starts when you log in, and carries out what the phone sends.

```text
 Android phone  --- same Wi-Fi --->  Mac helper  --->  volume / brightness
```

## First-time setup (about 5 minutes)

1. Download the helper file and a short setup guide (provided in your Files).
2. Run one setup command on the Mac. It shows the Mac's address and a 4-digit pairing code.
3. On the Mac, allow the helper in Privacy & Security → Accessibility once (needed for brightness).
4. Open the app on the phone, enter the address and code once. It's remembered after that.

After that: open the app, tap the buttons.

## Behaviour

- Each volume tap moves about 6% (same as the Mac's volume keys); Mute toggles on/off.
- Each brightness tap moves one step, the same as pressing the Mac's brightness keys.
- If the Mac is asleep or on another network, the app shows "Mac not reachable" and a Retry button.
- The pairing code stops other devices on your Wi-Fi from controlling the Mac.

## Limits

- Brightness works in steps only, with no exact percentage, because macOS has no official way to set it directly.
- Both devices must be on the same Wi-Fi.
- You try the app on your phone through the preview's phone view; installing it from Google Play needs a Google developer account later.

## Technical details

- **Phone app:** Expo (React Native) app scaffolded under `expo/`. Single screen; stores the Mac address and pairing code on the device. Calls `POST http://<mac-ip>:8765/<action>` with an `X-Pair-Code` header; polls `GET /status` for the volume level and mute state. Android cleartext HTTP allowed for the local network via build properties.
- **Mac helper:** a single Python 3 script using only the standard library (`http.server`), so nothing extra to install beyond Apple's Command Line Tools, which macOS offers to install automatically if they're missing.
  - Volume: `osascript -e "set volume output volume N"`, read with `output volume of (get volume settings)`, mute with `set volume output muted`.
  - Brightness: `osascript` System Events `key code 144` (up) / `145` (down); needs the one-time Accessibility permission.
  - Auth: a random 4-digit code generated at first run and saved next to the script; requests without it get 401.
  - Auto-start: an installer script writes a LaunchAgent plist in `~/Library/LaunchAgents` and loads it.
- **Delivery:** helper script, installer and setup guide saved to the user's Files as downloads. No Lovable Cloud, accounts or internet service needed.

## Optional ideas

- Find the Mac automatically on the Wi-Fi so there's no address to type.
- Volume slider for exact levels.
- Home-screen widget with the same buttons.
