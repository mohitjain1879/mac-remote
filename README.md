# Mac Remote

Control a Mac from an Android phone over your home Wi-Fi: volume, screen brightness, media keys,
a touchpad with clicks and pinch zoom, typing from the phone's keyboard, a Bluetooth switch, and
waking and unlocking the Mac with the phone's fingerprint.

Nothing goes over the internet and there is no account. The phone talks straight to a small helper
running on the Mac, and both must be on the same Wi-Fi.

| Folder | What it is |
| --- | --- |
| [`mac-app/`](mac-app) | The helper that runs on the Mac (Python that ships with macOS, plus a tiny Bluetooth app built during install). |
| [`expo/`](expo) | The Android phone app (Expo / React Native). |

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

   Type these into the Mac Remote app on your phone:
     Address:  192.168.1.20
     Code:     4821
   ```

   Keep this window open; you need the **Address** and the **Code** in Part 2.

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
3. Open **Mac Remote**. Type the **Address** and the 4-digit **Code** that Terminal printed, then
   tap **Connect**.
4. Make sure the phone is on the same Wi-Fi as the Mac, not on mobile data.

## Using it

- **Volume**: the on-screen buttons, or the phone's own volume buttons while the app is open.
- **Brightness**: the MacBook's built-in screen only.
- **Media keys**: Rewind, Play/Pause and Forward press Left arrow, Space and Right arrow on the Mac.
  They go to whichever app is in front, so click the video or player window on the Mac first.
- **Full screen**: double clicks where the Mac's cursor is. Put the cursor over the video first.
- **Wake / unlock** (first icon at the top, also on the touchpad): lights the Mac's screen up. While
  the Mac is locked the icon is a padlock: tap it, touch the phone's fingerprint sensor, and the Mac
  unlocks (after the optional setup in Part 1, step 4). Without that setup it only wakes the screen.
- **Touchpad** (icon at the top): slide to move, tap to click, double tap to double click, hold
  still for about a second, then release to right click, slide two fingers to scroll, swipe three fingers up for Mission Control or left and right to
  change desktop (sends Ctrl with the arrow keys), pinch with two fingers to zoom (sends Cmd + and Cmd -,
  so it works in browsers, Preview and most document apps). The slider underneath sets cursor speed.
- **Select text:** move the Mac cursor to the start of the text. Hold one finger on the phone’s
  touchpad for just under half a second until it says **Ready to select** and the phone gives a small tick, then keep that finger down
  and slide. It says **Selecting** while the left mouse button is held. Lift to finish selection;
  lifting does not send another click. Hold still for about a second and release for a right-click.
  Even a longer hold can become selection when you start sliding: no right-click happens until release.
  Dragging also moves objects in apps that support that, so start over text when you want selection.
  Adding another finger cancels the drag and releases the mouse; two-finger scroll/pinch and
  three-finger swipes keep their usual meanings. If the phone disconnects, the helper releases the
  button after about 2.5 seconds without drag traffic. While dragging, short renewal messages keep
  a paused selection held; these stop on release and are unrelated to Keep-awake.
  Update both the helper and phone app to use selection. Existing pairing and Accessibility access
  stay the same; no new permission is required. If the Mac refuses mouse control, allow python3
  under Privacy & Security → Accessibility, then restart with
  `launchctl kickstart -k "gui/$(id -u)/app.macremote.helper"`.
- **Keyboard** (icon at the top of the touchpad): opens the phone's keyboard. What you type goes to
  wherever the Mac's text cursor is, so click into a text field first. Typed text is never logged.
- **Bluetooth** (icon between touchpad and Settings): blue when the Mac's Bluetooth is on, grey
  when off; tap to switch. Switching it off disconnects Bluetooth keyboards, mice and headphones.
  If you change Bluetooth on the Mac itself, the icon can take about ten seconds to catch up.

## When something does not work

| What you see | What to do |
| --- | --- |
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

## Keep the Mac and screen awake

The coffee-cup icon immediately beside Wake/Unlock (on the main screen and touchpad) is **Keep-awake**.
Tap once: it turns green and keeps both the Mac and its screen awake. Tap again to turn it off.
If the display is already dark but the helper is reachable, enabling wakes it once. This does not
unlock the Mac or bypass its password.

The phone sends only one on/off command per tap. Mac Remote holds macOS's built-in
`caffeinate -d -i` sleep-prevention request locally, with no repeated key presses, mouse movements,
or keep-awake pings. It continues after you close the phone app or lose Wi-Fi. Normal status
refreshes while the app is open do not maintain keep-awake.

No additional permission or package is needed for keep-awake. Its own overhead is light, but an
awake Mac and lit screen **will use more battery than a sleeping Mac**. Turn it off when not needed.
It does not override closing the lid, manual sleep, shutdown, or low-battery protections.

It starts **off** after restarting the helper or Mac. To stop it from the Mac if the phone is unavailable,
restart just Mac Remote's helper in Terminal:

```bash
launchctl kickstart -k "gui/$(id -u)/app.macremote.helper"
```

Do not kill every `caffeinate` process: other apps may be using their own. Turning this feature off
releases only Mac Remote's request, so another app can still prevent sleep. To inspect macOS's
current sleep-prevention requests, run `pmset -g assertions`.

Install the new helper and updated phone app to use the icon. An older helper shows an update
message when tapped rather than claiming keep-awake is on.

## Send files from the phone to the Mac

The page-with-arrow icon just left of Settings on the main screen is **Send files**.

1. Tap it. The phone's own file picker opens; pick one file or several, of any kind.
2. The files are copied one after another into **Desktop/remote-media** on the Mac (the folder is
   created the first time). The remote shows which file is going ("2 of 5 · 40%") and a **Cancel**
   button, then says how many arrived. The files stay on the phone.
3. **First time only:** macOS may ask whether **python3** may access files in your **Desktop**
   folder. Choose **Allow**, then send the files again. If no question appears and the phone says
   the Mac refused its Desktop folder, open System Settings → Privacy & Security → Files and
   Folders, switch **Desktop Folder** on under python3, and restart the helper with
   `launchctl kickstart -k "gui/$(id -u)/app.macremote.helper"`.

**From another app (Share):** in Gallery, Files, WhatsApp or any other app, select one file or
several, tap **Share** and choose **Mac Remote** from the list. Mac Remote opens and sends them
right away, with the same progress and **Cancel**. If the phone is not connected to a Mac yet, it
says so and nothing is sent; connect, then share again. Sharing plain text or a link (no file)
sends nothing. This needs the phone app installed again after this feature was added.

Good to know:

- The Mac must be on, awake and on the same Wi-Fi. If it is not, the icon is dimmed; nothing is
  sent and nothing is queued for later.
- Nothing is overwritten: a second `photo.jpg` is saved as `photo 2.jpg`.
- A file appears in the folder only once it has fully arrived. A cancelled or interrupted file is
  removed from the Mac, and the remaining files are not sent.
- A file that does not fit on the Mac's disk is refused and the phone says so.
- Keep the remote open on the phone until the transfer finishes.
- Only the paired phone can send files, and they can only land in that one folder. The helper's
  log records how many bytes arrived, never file names.
