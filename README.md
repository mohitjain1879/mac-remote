# Mac Remote

Control a Mac from an Android phone over your home Wi-Fi: volume, screen brightness, media keys,
a touchpad with clicks and pinch zoom, typing from the phone's keyboard, and a Bluetooth switch.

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
- **Touchpad** (icon at the top): slide to move, tap to click, double tap to double click, hold
  still for half a second to right click, slide two fingers to scroll, swipe three fingers up for Mission Control or left and right to
  change desktop (sends Ctrl with the arrow keys), pinch with two fingers to zoom (sends Cmd + and Cmd -,
  so it works in browsers, Preview and most document apps). The slider underneath sets cursor speed.
- **Keyboard** (icon at the top of the touchpad): opens the phone's keyboard. What you type goes to
  wherever the Mac's text cursor is, so click into a text field first. Typed text is never logged.
- **Bluetooth** (icon between touchpad and Settings): blue when the Mac's Bluetooth is on, grey
  when off; tap to switch. Switching it off disconnects Bluetooth keyboards, mice and headphones.
  If you change Bluetooth on the Mac itself, the icon can take about ten seconds to catch up.

## When something does not work

| What you see | What to do |
| --- | --- |
| Phone says no Mac answered at that address | Same Wi-Fi on both? Mac awake? Routers sometimes give the Mac a new address: run `bash mac-app/install.sh` again and type the new Address. You can also try the `Name.local` address the installer prints. |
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

This stops the helper, deletes `~/.mac-remote` and forgets the Bluetooth permission. To remove the
Accessibility entry too, delete python3 under Privacy & Security > Accessibility.

## Safety

- The helper only answers on your local network and every request needs the 4-digit code.
- Anyone on the same Wi-Fi who knows the code can control the Mac, so do not use it on shared or
  public Wi-Fi.
