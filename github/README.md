# Mac Remote

Control a Mac from an Android phone over your home Wi-Fi: volume, mute, screen brightness, media keys,
a touchpad with clicks and pinch zoom, typing from the phone's keyboard, and a Bluetooth switch.

Nothing goes over the internet and there is no account. The phone talks straight to a small helper that
runs on the Mac.

```text
 Android phone  --- same Wi-Fi --->  Mac helper  --->  volume / brightness / keys / cursor / Bluetooth
```

| Folder | What it is |
| --- | --- |
| `android-app/` | The phone app (Expo / React Native). The ready-to-install `mac-remote.apk` sits in this folder. |
| `mac-app/` | The Mac helper: one Python script, an installer, and a tiny Bluetooth app that the installer builds. |

## What you need

- A Mac (the brightness buttons work on a MacBook's built-in screen only).
- An Android phone.
- Both on the **same Wi-Fi network**.
- About ten minutes, once.

You do not need to install Python, Homebrew or anything else. The helper uses only what ships with macOS
plus Apple's Command Line Tools, which the installer asks macOS to install if they are missing.

---

## Part 1: set up the Mac

### 1. Get the `mac-app` folder onto the Mac

Download this repository (green **Code** button, then **Download ZIP**) and unzip it, or clone it. The
steps below assume it ended up in `~/Downloads/Mac-Remote`. If yours is somewhere else, change the path.

### 2. Run the installer

Open the **Terminal** app, paste this line and press Return:

```bash
bash ~/Downloads/Mac-Remote/mac-app/install.sh
```

**If you see "macOS needs Apple's Command Line Tools first":** a window opens. Click **Install**, agree,
and wait until it says the software was installed (this can take several minutes). Then run the same line
again. This happens only once per Mac.

When the installer finishes, Terminal prints something like:

```text
The helper is running.

Type these into the Mac Remote app on your phone:
  Address:  192.168.1.20
  Code:     4821
```

Keep this window open; you need the **Address** and the **Code** in Part 2.

The helper now starts by itself every time you log in. You never have to open it.

### 3. Answer the questions macOS asks

macOS protects the things this helper controls, so it asks for permission. Some questions appear during
the install, others the first time you use a feature from the phone. Here is every one, in the order you
are likely to meet it.

#### a. "Do you want the application python3 to accept incoming network connections?"

Click **Allow**. Without it the phone cannot reach the Mac and the app shows "Mac not reachable".

If you clicked Deny by mistake: System Settings > Network > Firewall > Options, find `python3` and set it
to **Allow incoming connections**.

#### b. "Mac Remote would like to use Bluetooth"

This appears during the install. Click **Allow**. Terminal then prints `Bluetooth: allowed.`

- You do **not** need to quit or restart anything after this one. "Mac Remote" is a tiny app that opens
  for a moment each time it is needed and closes again by itself.
- If you clicked Don't Allow, the Bluetooth page of System Settings opens. Switch **Mac Remote** on there
  (System Settings > Privacy & Security > Bluetooth).
- If Terminal printed `Bluetooth: no answer yet`, tap the Bluetooth icon in the phone app later and click
  Allow on the Mac when the question appears.

#### c. Accessibility: needed for media keys, brightness, the touchpad, zoom and typing

Volume and mute work without this. Everything that presses a key or moves the cursor needs it.

1. On the phone, tap **Play/Pause** (or any media key) once. The Mac shows a window saying python3 would
   like to control this computer using accessibility features.
2. Click **Open System Settings**. You land on Privacy & Security > Accessibility.
3. Switch on the entry called **python3**. macOS asks for your password or Touch ID.
4. **Restart the helper.** This step is easy to miss: a helper that was already running when you switched
   the permission on can still be refused. Either run the installer line from step 2 again, or run:

   ```bash
   launchctl kickstart -k "gui/$(id -u)/app.macremote.helper"
   ```

5. Tap the media key on the phone again. It should work now.

If no window appeared in step 1, add python3 by hand: System Settings > Privacy & Security >
Accessibility, click **+**, press **Cmd+Shift+G**, type `/usr/bin/python3`, press Return, click Open, and
switch it on. Then restart the helper as in step 4.

If python3 is already in the list and switched on but the keys still do nothing, switch it off and on
again, then restart the helper.

---

## Part 2: set up the phone

### 1. Install the app

1. On the phone, open this repository and download `android-app/mac-remote.apk`.
2. Open the downloaded file. Android says your browser (or Files app) is not allowed to install apps:
   tap **Settings**, switch on **Allow from this source**, then go back.
3. Tap **Install**. If Play Protect warns that it does not recognise the developer, tap **More details**
   and then **Install anyway**. The app is not on Google Play, which is why Android asks.
4. Tap **Open**.

### 2. Connect it to the Mac

1. The app opens on **Connect to your Mac**.
2. Type the **Address** from Terminal (for example `192.168.1.20`) and the 4-digit **Code**.
3. Tap **Connect**.

The phone remembers both. Next time you just open the app.

---

## Using it

**Main screen**

- **Volume**: down, mute and up. The phone's own volume buttons also change the Mac's volume while the
  app is open; the phone's volume is left alone.
- **Brightness**: down and up, in the same steps as the Mac's brightness keys.
- **Media**: Rewind, Play/Pause and Forward press the Left arrow, Space and Right arrow keys on the Mac.
  They go to whichever app is in front, so click the video or player window on the Mac first.
- **Full screen** (next to Media): double clicks where the Mac's cursor is. Put the cursor on the video
  first. It works in players that use a double click for full screen.
- **Top right icons**: touchpad, Bluetooth, settings.
  - **Bluetooth** is blue while the Mac's Bluetooth is on and grey while it is off. Tap to switch it.
    Switching it off disconnects Bluetooth keyboards, mice and headphones from the Mac. If you change
    Bluetooth on the Mac itself, the icon can take about ten seconds to catch up.
  - **Settings** lets you enter a different address or code.

**Touchpad screen**

- Slide one finger to move the cursor.
- Tap once to click, twice to double click, hold still for half a second to right click.
- Pinch with two fingers to zoom. This presses Cmd and + or Cmd and -, so it works in apps that use
  those shortcuts (browsers, Preview, most document apps).
- The keyboard icon at the top opens the phone's keyboard. What you type, Backspace and Return go to
  wherever the Mac's text cursor is, so click into a text field on the Mac first.
- The **Cursor speed** slider under the touchpad is remembered on the phone.

---

## If something doesn't work

**"Mac not reachable"**

- Check that the phone and the Mac are on the same Wi-Fi (not a guest network, not mobile data) and that
  the Mac is awake.
- Routers sometimes give the Mac a new address. Run the installer line again; it prints the current
  address. Enter it under Settings in the app. The code stays the same.
- Check that you allowed incoming connections for python3 (Part 1, step 3a).

**"Wrong code"**

- The code is the one Terminal printed. Five wrong tries lock that phone out for five minutes.
- To see the code again: `/usr/bin/python3 ~/.mac-remote/macremote.py --show-code`

**Volume works, but media keys, brightness, touchpad or typing do nothing**

- That is the Accessibility permission (Part 1, step 3c). Switch python3 on, then **restart the helper**.
- To test the keys without the phone, run this and click the player window before the five-second
  countdown ends:

  ```bash
  /usr/bin/python3 ~/.mac-remote/macremote.py --test-media
  ```

  Terminal reports `event posted to macOS` or `FAILED` for each key.

**The Bluetooth icon does not switch**

- Open System Settings > Privacy & Security > Bluetooth and make sure **Mac Remote** is switched on.
- If Terminal said `Could not build the Bluetooth switch` during the install, the reason is in
  `~/.mac-remote/bluetooth-build.log`. Everything else still works.

**The keyboard icon on the touchpad is greyed out**

- The Mac is running an older helper. Run the installer line again.

**See what the Mac is doing**

```bash
tail -f ~/.mac-remote/helper.log
```

Leave this running and tap something on the phone. Typed text is never written to this log.

**Restart the helper**

```bash
launchctl kickstart -k "gui/$(id -u)/app.macremote.helper"
```

---

## Updating

- **Mac**: download the newer `mac-app` folder and run the installer line again. The address, the code,
  start-at-login and the permissions stay as they are. If the Bluetooth part changed, macOS may ask once
  more whether Mac Remote may use Bluetooth; click Allow.
- **Phone**: install the newer `mac-remote.apk` over the old one. The saved address and code stay.

## Removing it

On the Mac:

```bash
bash ~/Downloads/Mac-Remote/mac-app/uninstall.sh
```

This stops the helper, removes it from login, and deletes `~/.mac-remote`. You can also remove python3
from Privacy & Security > Accessibility afterwards. On the phone, uninstall the app as usual.

---

## For developers

**How it talks.** The helper listens on port `8765` (change it with the `MAC_REMOTE_PORT` environment
variable). Every request carries the pairing code in an `X-Pair-Code` header. The routes and the JSON
shape live in `mac-app/macremote.py` and are mirrored by `android-app/lib/remote.ts` and
`android-app/lib/mac.ts`; change both sides together.

**Security.** The code is 4 digits and the traffic is plain http, which is acceptable only on a network
you trust. Do not forward the port to the internet.

**Mac helper**

- `macremote.py`: the server. Python standard library only.
- `bluetooth.m`: compiled by `install.sh` into `~/.mac-remote/Mac Remote.app`, because macOS grants
  Bluetooth access only to an app with its own usage description.
- Tests: `cd mac-app && python3 -m unittest test_pointer`

**Android app**

```bash
cd android-app
bun install            # or npm install
bun test               # unit tests
```

To build your own APK you need a JDK 17 and the Android SDK (Android Studio installs both):

```bash
bunx expo prebuild --platform android
cd android && ./gradlew assembleRelease
# result: android/app/build/outputs/apk/release/app-release.apk
```

Sign the release build with your own keystore before sharing it with anyone else.
