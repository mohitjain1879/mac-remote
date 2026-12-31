# Mac Remote

**Your Android phone as a remote, touchpad, keyboard and file sender for your Mac.**
It works over your own Wi-Fi: no account, no cloud, nothing leaves your home network.

## What it can do

| | Feature | In short |
| --- | --- | --- |
| 📡 | **Find your Mac** | Discover nearby helpers, select your Mac and enter its code; manual entry is always available. |
| 🔊 | **Volume** | Up, down and mute, also with the phone's own volume buttons. |
| ☀️ | **Brightness** | Dim or brighten the MacBook's built-in screen. |
| ⏯️ | **Media keys** | Rewind, Play/Pause, Forward and a one-tap full screen for videos. |
| 🖱️ | **Touchpad** | Move, click, double click, right click, with adjustable cursor speed. |
| ✍️ | **Text selection and drag** | Hold, then slide, exactly like holding the mouse button. |
| 👆 | **Gestures** | Two-finger scroll, pinch to zoom, three-finger swipes for Mission Control and desktops. |
| ⌨️ | **Keyboard** | Type on the phone's keyboard, the text appears on the Mac. |
| 🔓 | **Wake and unlock** | Light up a dark screen, and unlock the Mac with the phone's fingerprint. |
| ☕ | **Keep awake** | One tap stops the Mac and its screen from sleeping; one tap lets it sleep again. |
| 🔵 | **Bluetooth switch** | See whether the Mac's Bluetooth is on and switch it. |
| 📁 | **Send files** | Send any files, several at once, to `Desktop/remote-media` on the Mac. |
| 📤 | **Share to Mac** | Mac Remote appears in Android's Share list, so any app can send files to the Mac. |

Why it is pleasant to live with:

- **Private.** The phone talks straight to a small helper on the Mac. There is no server in between.
- **Nothing to install on the Mac** beyond Apple's own Command Line Tools. The helper is Python
  that ships with macOS.
- **Always there.** The helper starts by itself when you log in to the Mac.
- **Careful.** Typed text and file names are never logged, the Mac password never leaves the
  Mac's Keychain, and files are never overwritten or left half-copied.

## Contents

- [What you need](#what-you-need)
- [Part 1: Set up the Mac](#part-1-set-up-the-mac)
- [Part 2: Set up the phone](#part-2-set-up-the-phone)
- [Using it](#using-it)
- [When something does not work](#when-something-does-not-work)
- [Updating](#updating) · [Removing it from the Mac](#removing-it-from-the-mac)
- [Safety](#safety)
- [How it works](#how-it-works)

## What you need

- A Mac (MacBook for brightness: only the built-in screen is supported) and an Android phone.
- Both on the **same Wi-Fi network**. Guest networks and some office networks block devices from
  seeing each other; a normal home network works.
- About ten minutes the first time, most of it clicking Allow on the Mac.

## Part 1: Set up the Mac

### 1. Get the code

Click **Code > Download ZIP** on this page and unzip it, or:

```
git clone https://github.com/mohitjain1879/mac-remote.git
```

### 2. Run the installer

Open the **Terminal** app, go into the downloaded folder and run:

```
cd ~/Downloads/mac-remote-main      # or wherever the folder is
bash mac-app/install.sh
```

What can happen now, in order:

1. **"The xcode-select command requires the command line developer tools."**
   Click **Install**, wait until it finishes (a few minutes), then **run the same command again**.
   The first run stops here on purpose.
2. **"Do you want the application python3 to accept incoming network connections?"**
   Click **Allow**. If you click Deny, the phone will never find the Mac; fix it under
   System Settings > Network > Firewall > Options, then run the installer again.
3. **"Mac Remote would like to use Bluetooth."**
   Click **Allow**. This is the small app the installer just built; it is what switches Bluetooth.
   You do not need to quit or restart anything after this one.
   If you clicked Don't Allow, System Settings opens on Privacy & Security > Bluetooth: switch
   **Mac Remote** on there.
4. Terminal prints something like:

   ```
   The helper is running.
   Bluetooth: allowed. The Bluetooth icon in the app can switch it.

   On the phone, tap Find my Mac, select this Mac, and enter the code.
   If it is not listed, tap Can't find your device? and enter the address and code below:
     Address:  192.168.1.20
     Code:     4821
   ```

   Keep this window open; you need the **Code** in Part 2. The **Address** is the fallback if discovery cannot find the Mac.

The helper now starts by itself every time you log in to the Mac. You never have to open it.

### 3. Allow Accessibility (needed for media keys, touchpad, typing and brightness)

macOS does not let anything press keys or move the cursor until you allow it. Volume works
without this; everything else needs it.

1. On the phone (after Part 2), tap **Play/Pause** once. The Mac shows
   *"python3 would like to control this computer using accessibility features"*.
2. Click **Open System Settings**. You land on Privacy & Security > Accessibility.
3. Switch on **python3**. Enter your Mac password if asked.
   - If python3 is not in the list: click **+**, press **Cmd + Shift + G**, type `/usr/bin/python3`,
     press Return, click Open, then switch it on.
4. **Restart the helper.** This step is easy to miss: the helper that is already running keeps
   being refused until it is started again. In Terminal:

   ```
   launchctl kickstart -k "gui/$(id -u)/app.macremote.helper"
   ```

   (Running `bash mac-app/install.sh` again does the same.)
5. Tap Play/Pause on the phone again. It now works.

### 4. Optional: unlock the Mac with the phone's fingerprint

The phone cannot replace the Mac's own Touch ID key. Instead, after the phone checks your
fingerprint, the helper types your Mac password into the lock screen for you.

1. Do Part 2 first, so the phone is connected.
2. In Terminal on the Mac:

   ```
   bash mac-app/install.sh --unlock
   ```

   It asks for the password you unlock the Mac with, twice; nothing shows while you type. The
   password is saved in the Mac's Keychain. It is never sent to the phone and never logged.
3. **Within two minutes**, on the phone: tap the **Settings** icon, then **Set up fingerprint unlock**,
   and touch the sensor. If you were too slow, run the command again.
4. If the Mac asks whether python3 may control **System Events**, click **Allow**.
5. Test it: lock the Mac (Ctrl + Cmd + Q), then tap the lock icon in the app.

Good to know:

- The password is typed only while the Mac shows its lock screen, never into an open app.
- It needs the Accessibility step above (step 3), including the helper restart.
- Anyone whose fingerprint is saved on the phone can unlock the Mac this way.
- Three failed unlocks in a row switch it off; run the command from step 2 to set it up again.
- If you change your Mac password, run the command from step 2 again.
- After a restart of the Mac, the first login must be typed on the Mac itself.
- To remove it: `bash mac-app/install.sh --forget-unlock`.

## Part 2: Set up the phone

1. Download the APK from this repo's [Releases](https://github.com/mohitjain1879/mac-remote/releases)
   page on the phone and open it.
2. Android says it cannot install apps from this source. Tap **Settings**, switch on
   **Allow from this source** for your browser or Files app, go back and tap **Install**.
   If Play Protect asks, choose **Install anyway**.
3. Make sure the phone and Mac are on the same Wi-Fi, or connect the Mac to the phone's hotspot.
   Internet access is not required; the two devices must be able to reach each other locally.
4. Open **Mac Remote**, tap **Find my Mac**, then select your Mac from the list.
   If Android asks for local network access, choose **Allow**. Android versions that do not require
   a permission will start discovery without a popup; no Bluetooth or location permission is needed.
5. Enter the 4-digit **Code** that Terminal printed and tap **Connect**. Discovery fills the address
   for you, but never bypasses the code. Wrong codes do not save a connection.
6. **Can't find your device?** is always at the bottom, even when Macs appear. Tap it to enter the
   **Address** and **Code** manually. A failed or empty scan also offers **Enter address manually**.
   If Android has blocked local-network access, enable it in the phone's app settings; manual entry
   cannot bypass that restriction.

Install both the updated phone app and helper to use discovery. The phone app needs a fresh install
because discovery includes native Android code. Existing saved connections still open the remote
immediately. **Settings** opens nearby discovery, **Edit saved address** opens manual editing,
and **Cancel** returns without replacing your saved connection. A changed address is not silently
saved: reopen Settings and select the Mac again when switching between Wi-Fi and your hotspot.

Discovery runs for about ten seconds and stops when you leave setup or background the app.
The browser-based Quick view cannot scan real devices and offers manual setup instead.

### Without internet, or on the phone's hotspot

The phone talks to the Mac directly through your router, never through the internet, so everything
keeps working when the internet is down as long as both devices stay on the same Wi-Fi.

A phone hotspot works too, even with mobile data off: connect the Mac to the hotspot, open
**Settings** in the app and tap **Find my Mac** again. The Mac gets a different address on every
network, so a connection saved at home shows **Mac unreachable** on the hotspot until you do this.
If the search finds nothing there, read the Mac's address with `ipconfig getifaddr en0` in Terminal
and enter it under **Can't find your device?**; the code stays the same.

## Using it

The main screen has the volume, brightness and media buttons. The row of icons at the top is, from
left to right: **Wake / Unlock**, **Keep awake**, **Touchpad**, **Bluetooth**, **Send files** and
**Settings**. The Mac must be on, awake and on the same Wi-Fi as the phone.

### Volume, brightness and media

- **Volume**: the on-screen buttons, or the phone's own volume buttons while the app is open
  (the phone's own volume is left alone).
- **Brightness**: the MacBook's built-in screen only.
- **Media keys**: Rewind, Play/Pause and Forward press Left arrow, Space and Right arrow on the Mac.
  They go to whichever app is in front, so click the video or player window on the Mac first.
- **Full screen**: double clicks where the Mac's cursor is. Put the cursor over the video first.

### Touchpad

Tap the touchpad icon at the top. The slider underneath sets the cursor speed.

| On the phone | On the Mac |
| --- | --- |
| Slide one finger | Move the cursor |
| Tap | Click |
| Double tap | Double click |
| Hold still about a second, then lift | Right click (sent when you lift) |
| Hold just under half a second, then slide | Hold the mouse button and drag: select text, move things |
| Slide two fingers | Scroll |
| Pinch two fingers | Zoom in and out (Cmd + and Cmd -) |
| Swipe three fingers up | Mission Control (Ctrl + Up) |
| Swipe three fingers left or right | Change desktop (Ctrl + Left / Right) |

The touchpad tells you what it understood: **Ready to select** with a small tick after the short
hold, **Selecting** while the button is held, **Release to right-click** with a stronger vibration
after the long hold, and **Click sent**, **Double-click sent** or **Right-click sent** afterwards.

**Selecting text:** move the cursor to where the text starts, hold until **Ready to select**, then
slide with the same finger and lift where the selection should end. Lifting does not send an extra
click. Sliding always wins over right click, even after a long hold. Adding another finger cancels
the drag and releases the button. If the phone loses Wi-Fi in the middle of a drag, the Mac lets go
of the button by itself after about 2.5 seconds.

Pinch zoom works in browsers, Preview and most document apps, because it sends their zoom shortcuts.

### Keyboard

The keyboard icon at the top of the touchpad opens the phone's keyboard. What you type goes to
wherever the Mac's text cursor is, so click into a text field first. Typed text is never logged.

### Wake and unlock

The first icon at the top, also on the touchpad, lights the Mac's screen up. While the Mac is
locked the icon is a padlock: tap it, touch the phone's fingerprint sensor, and the Mac unlocks
(after the optional setup in Part 1, step 4). Without that setup it only wakes the screen.

### Keep awake

The coffee-cup icon beside Wake / Unlock, on the main screen and the touchpad. Tap once: it turns
green and keeps both the Mac and its screen awake. Tap again to let the Mac sleep as usual.

- The phone sends one command per tap. After that the Mac keeps itself awake with macOS's built-in
  `caffeinate -d -i`, with no fake key presses, mouse movements or repeated messages from the
  phone. It carries on after you close the app or the phone leaves the Wi-Fi.
- If the screen is already dark, switching it on lights the screen once. It does not unlock the Mac.
- It needs no extra permission. Its own cost is tiny, but an awake Mac with a lit screen
  **uses more battery than a sleeping one**, so switch it off when you are done.
- It does not override closing the lid, choosing Sleep, shutting down or low-battery protection.
- It starts **off** after the Mac or the helper restarts.
- To stop it from the Mac when the phone is not around, restart the helper:

  ```
  launchctl kickstart -k "gui/$(id -u)/app.macremote.helper"
  ```

  Do not kill every `caffeinate` process: other apps may have their own. `pmset -g assertions`
  shows everything that is currently keeping the Mac awake.

### Bluetooth

The icon between Touchpad and Send files is blue when the Mac's Bluetooth is on and grey when it
is off; tap to switch. Switching it off disconnects Bluetooth keyboards, mice and headphones. If
you change Bluetooth on the Mac itself, the icon can take about ten seconds to catch up.

### Send files

**From the app:** tap the page-with-arrow icon just left of Settings. The phone's file picker
opens; pick one file or several, of any kind.

**From any other app:** in Gallery, Files, WhatsApp or anywhere else, select one file or several,
tap **Share** and choose **Mac Remote**. The app opens and sends them right away. Sharing plain
text or a link (no file) sends nothing.

Either way, the files are copied one after another into **Desktop/remote-media** on the Mac (the
folder is created the first time). The app shows which file is going ("2 of 5 · 40%") with a
**Cancel** button, then says how many arrived. The files stay on the phone.

**First time only:** macOS may ask whether **python3** may access files in your **Desktop** folder.
Choose **Allow**, then send the files again. If no question appears and the phone says the Mac
refused its Desktop folder, open System Settings > Privacy & Security > Files and Folders, switch
**Desktop Folder** on under python3, and restart the helper with
`launchctl kickstart -k "gui/$(id -u)/app.macremote.helper"`.

Good to know:

- Files keep the names they have on the phone. Only these are adjusted: a name that is already
  taken becomes `photo 2.jpg` (nothing is overwritten), a `:` becomes `-`, a leading dot is
  dropped so the file is not hidden, and a file with no ending gets one when its contents are a
  known kind (`.jpg`, `.png`, `.heic`, `.mp4`, `.pdf` and other common ones).
- A file appears in the folder only once it has fully arrived. A cancelled or interrupted file is
  removed from the Mac, and the remaining files are not sent.
- If the Mac is not reachable, the icon is dimmed; nothing is sent and nothing is saved for later.
  If the phone is not connected to a Mac when you share, it says so; connect, then share again.
- A file that does not fit on the Mac's disk is refused and the phone says so.
- Keep the app open on the phone until the transfer finishes.
- Only the paired phone can send files, and they can only land in that one folder. The helper's
  log records how many bytes arrived, never file names.

## When something does not work

| What you see | What to do |
| --- | --- |
| Nearby discovery finds no Macs | Update both apps, keep the Mac awake with its helper running, and check the same Wi-Fi/hotspot. Guest-network isolation or blocked multicast can hide announcements. Try again, or use **Can't find your device?** for manual entry. Then check the Mac with the two rows below. |
| Is the Mac announcing itself? | Run `dns-sd -B _macremote._tcp` in Terminal (Ctrl+C stops it). Your Mac's name should appear within a few seconds. If nothing appears under `...STARTING...`, the Mac is not announcing: see the next row. |
| Helper log says `discovery: unavailable` or mentions `libdns_sd.dylib` | Run `tail -n 20 ~/.mac-remote/helper.log`. A working helper logs `discovery: announcing this Mac to nearby phones`. Older helpers looked for a file that current macOS no longer has; download the latest code and run `bash mac-app/install.sh` again. |
| Phone says **Mac unreachable** after changing network | The Mac has a new address on the new Wi-Fi or hotspot. Open **Settings**, tap **Find my Mac** and select it again, or enter the new address manually. |
| Phone says no Mac answered at that address | Same Wi-Fi on both? Mac awake? Routers sometimes give the Mac a new address: run `bash mac-app/install.sh` again and type the new Address. You can also try the `Name.local` address the installer prints. |
| Wake icon says the Mac may be fully asleep | A MacBook in deep sleep (lid closed, or a long time on battery) switches Wi-Fi off, so nothing can reach it. Open the lid or press a key. It stays reachable longer when plugged in. |
| Fingerprint passes but the Mac stays locked | Is the saved password still your Mac password? Run `bash mac-app/install.sh --unlock` again. Is Accessibility on for python3 (Part 1, step 3)? The reason is in `~/.mac-remote/helper.log` on lines starting with "unlock:". |
| "Your Mac refused this phone" or unlock stopped working | It was switched off after three failures, or the app was reinstalled. Do Part 1, step 4 again. |
| "That code doesn't match" | Use the Code from the last installer run. Five wrong codes lock that phone out for five minutes. |
| Volume works; media keys, touchpad or typing do nothing | Accessibility is not on for python3, or the helper was not restarted after switching it on. Do Part 1, step 3, including the restart. |
| Brightness does nothing | Same Accessibility step. Only the built-in MacBook screen is supported. |
| Bluetooth icon does not switch | System Settings > Privacy & Security > Bluetooth: switch **Mac Remote** on. Then tap the icon again. |
| Keyboard icon is greyed out | The Mac is running an older helper. Run `bash mac-app/install.sh` again. |
| "Could not build the Bluetooth switch" during install | Everything else still works. The reason is in `~/.mac-remote/bluetooth-build.log`. |
| Keep awake, Send files or the keyboard icon says to update the Mac helper | The Mac is running an older helper. Run `bash mac-app/install.sh` again from the newest code. |
| Send files icon is dimmed | The Mac is not reachable: check Wi-Fi and that the Mac is awake. |
| Phone says the Mac refused its Desktop folder | System Settings > Privacy & Security > Files and Folders: switch **Desktop Folder** on under python3, then restart the helper (command in Part 1, step 3). |
| Mac Remote is missing from the Share list | Install the newest phone app; older installs do not have it. |
| A tap shows **Click sent** but the Mac opens a menu | The cause is on the Mac: check that no Ctrl key is stuck, and install the newest helper. |
| The Mac briefly shows a "Mac Remote" message | That is the helper saying what failed. It closes by itself. |

To watch what the Mac is doing while you tap things on the phone:

```
tail -f ~/.mac-remote/helper.log
```

To test the media keys without the phone (click the player window during the five-second countdown):

```
/usr/bin/python3 ~/.mac-remote/macremote.py --test-media
```

## Updating

Download the new code and run `bash mac-app/install.sh` again. The Address, Code, start-at-login
and permissions stay as they are. If the Bluetooth part changed, macOS asks once more whether
Mac Remote may use Bluetooth: click Allow.

## Removing it from the Mac

```
bash mac-app/uninstall.sh
```

This stops the helper, deletes `~/.mac-remote`, removes the saved unlock password from the Keychain
and forgets the Bluetooth permission. To remove the
Accessibility entry too, delete python3 under Privacy & Security > Accessibility.

## Safety

- The helper only answers on your local network and every request needs the 4-digit code.
- Anyone on the same Wi-Fi who knows the code can control the Mac, so do not use it on shared or
  public Wi-Fi.
- The code alone cannot unlock the Mac. Unlocking also needs a secret key that the phone only
  releases after a fingerprint check; the Mac password itself stays in the Mac's Keychain. That key
  crosses your Wi-Fi once, during the two-minute setup, so do the setup on your home network.
- Typed text, file names and the Mac password are never written to the helper's log.

## How it works

| Folder | What it is |
| --- | --- |
| [`mac-app/`](mac-app) | The helper that runs on the Mac: Python that ships with macOS, plus a tiny **Mac Remote** app the installer builds for Bluetooth. |
| [`expo/`](expo) | The Android phone app (Expo / React Native). |

- Nearby discovery uses Bonjour/mDNS: the helper announces only its name, service port and protocol version; Android uses its built-in Network Service Discovery. The code, password and files are never advertised. An announcement is not authentication. The helper registers through the Bonjour functions built into macOS's system library and falls back to macOS's own `dns-sd` tool, so nothing extra is installed.
- The helper listens on port 8765 on your local network. The phone sends it small requests over
  plain http, each one carrying the 4-digit code. There is no server and no internet traffic.
- Volume uses macOS's own scripting. Media keys, the touchpad, typing and gestures are real key,
  mouse and scroll events, which is why macOS asks for Accessibility access.
- Scroll is sent as real scroll-wheel events. Three-finger swipes and pinch are sent as the Mac's
  own shortcuts (Ctrl + arrows, Cmd + and Cmd -), because macOS has no public way to post trackpad
  gestures.
- Bluetooth is read and switched by the small **Mac Remote** app, because macOS only grants
  Bluetooth access to a real app.
- Waking uses `caffeinate -u`. Unlocking: the phone proves itself with a one-time signed answer
  using a key it only releases after a fingerprint check; the helper then reads the Mac password
  from the Keychain and types it, and only while the lock screen is showing.
- Files travel one per request and are written to a hidden temporary file, then renamed into
  place when complete.
