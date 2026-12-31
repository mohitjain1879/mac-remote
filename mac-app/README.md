# Mac Remote helper: setup

This small helper runs quietly on your Mac and carries out what the Mac Remote app on your phone sends.

## Set up (once)

1. Unzip the download. You get a folder called `mac-remote-helper`.
2. Open the **Terminal** app on the Mac, paste this line and press Return:

   ```
   bash ~/Downloads/mac-remote-helper/install.sh
   ```

   If macOS asks to install "Command Line Tools", click Install, wait, then run the line again.
3. Terminal prints an **Address** and a 4-digit **Code**. In the updated phone app, tap **Find my Mac**,
   select this Mac, enter its **Code**, and tap **Connect**. Allow local network
   access if Android asks. No popup is expected on Android versions that do not require permission.
   **Can't find your device?** is always at the bottom and opens manual **Address** and **Code** entry.

The helper now starts by itself whenever you log in to the Mac.

## Nearby discovery

Install this updated helper and reinstall the updated phone app. The helper announces its Mac name,
service port and protocol version through macOS's built-in Bonjour library. No extra Mac program
or package is needed, and no code, password, files or control status is advertised.

Both devices must be on the same Wi-Fi, or the Mac connected to the phone's hotspot. They do not
need internet. Keep the Mac awake with the helper running. Guest Wi-Fi, device isolation and
blocked multicast can prevent discovery. An empty or failed scan offers manual entry; the
**Can't find your device?** link is present even when other Macs are listed.

Settings in the phone app lets you discover again or **Edit saved address**. Saved pairings are
not silently replaced when the Mac changes network. Cancel keeps the previous connection.
If discovery alone fails, manual entry may still work; if all local traffic or local-network
permission is blocked, neither path can connect until that is fixed.

If macOS asks for incoming connections or local-network access for the helper, choose **Allow**.
If access was denied, enable the helper in the corresponding Firewall or Privacy & Security setting,
then restart it with `launchctl kickstart -k "gui/$(id -u)/app.macremote.helper"` and try again.
Bonjour failures are logged as `discovery:` in `~/.mac-remote/helper.log`; they do not stop manual control.
The helper announces through the Bonjour functions built into macOS and, if those are missing, through
macOS's own `dns-sd` tool. A working announcement logs `discovery: announcing this Mac to nearby phones`. To see what the Mac
announces, run `dns-sd -B _macremote._tcp` in Terminal (Ctrl+C stops it); your Mac's name should appear.

## Touchpad and full screen

Install this updated helper with the same command above, then install the updated phone app.
Your existing code and start-at-login setup stay the same.

- Tap the touchpad icon just left of Settings to open the touchpad. Slide one finger to move the Mac cursor;
  tap once to click, twice to double click, and hold still for about a second, then release to right click.
- The Full screen icon beside Media double clicks at the Mac cursor's current position. Move the cursor onto
  the video first. This toggles full screen only in players that use double click for that action.
- Pinch with two fingers on the touchpad to zoom: spreading presses Cmd and +, pinching presses Cmd and -,
  so it zooms in apps that use those shortcuts (browsers, Preview, most document apps).
- Slide two fingers to scroll: the page follows your fingers, as on a phone.
- Swipe three fingers up to open Mission Control, or left and right to move between desktops and full-screen
  apps. These press Ctrl with the arrow keys, so they need the Mission Control shortcuts under System Settings >
  Keyboard > Keyboard Shortcuts > Mission Control to be switched on, which they are unless you changed them.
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
- The keyboard icon at the top of the touchpad opens the phone's keyboard. What you type, Backspace and Return
  go to wherever the Mac's text cursor is. Typed text is never written to the helper's log.
- The Cursor speed slider under the touchpad is remembered on the phone.
- Mouse controls use the same Accessibility permission as the media keys. After granting permission,
  **restart the helper** by running the installation command again. A process already running may still be refused.
- If a mouse action fails, the helper logs the failure on the Mac and attempts to show a notification.

## If something doesn't work

- **The app says "Mac not reachable".** Check that the phone and the Mac are on the same Wi-Fi and the Mac is awake.
  If the Mac's address changed (routers sometimes do that), run the line from step 2 again and enter the new address.
- **macOS asks "Do you want the application python3 to accept incoming network connections?"** Click Allow.
- **Rewind, Play/Pause and Forward do nothing.** These press the Left arrow, Space and Right arrow keys on the Mac,
  and macOS only allows that once you switch the helper on. The first time you tap one of them, the Mac shows a
  window asking for Accessibility access: click **Open System Settings** and switch on the entry it added
  (usually called `python3`). If no window appears, add it by hand as described in the next point.
  If the keys still do nothing afterwards, run the line from step 2 again.
  The keys go to whichever app is in front on the Mac, so click the video or player window first.

  To see what the Mac is doing, leave this running in Terminal while you tap one media key:

  ```
  tail -f ~/.mac-remote/helper.log
  ```

  A media tap now records whether it reached the helper, whether Accessibility is trusted, and whether macOS
  accepted the keyboard event. Failures also appear as a Mac notification. If there is no new log line, reinstall
  this helper with the command in step 2 so the Mac is not still running an older copy.

  To test the Mac without the phone, run:

  ```
  /usr/bin/python3 ~/.mac-remote/macremote.py --test-media
  ```

  Click the player window before the five-second countdown ends. The test presses Left arrow, Space and Right
  arrow, and Terminal reports either `event posted to macOS` or `FAILED` for each one.
- **Volume works but brightness doesn't.** Open System Settings → Privacy & Security → Accessibility, click +,
  press Cmd+Shift+G, type `/usr/bin/python3`, add it and switch it on. Then try again.
- **"Wrong code" five times** locks that phone out for five minutes.

## Remove it

```
bash ~/Downloads/mac-remote-helper/uninstall.sh
```

## Bluetooth

- The Bluetooth icon between the touchpad and Settings icons is blue while the Mac's Bluetooth is on and grey
  while it is off. Tap it to switch Bluetooth on or off.
- macOS only lets something listed under System Settings > Privacy & Security > Bluetooth switch
  Bluetooth, and python3 started at login cannot be listed. So `install.sh` builds a tiny app,
  `~/.mac-remote/Mac Remote.app` (from `bluetooth.m`, with the compiler in Apple's Command Line Tools),
  and the Mac asks once whether "Mac Remote" may use Bluetooth; choose Allow.
- The helper also asks that app whether Bluetooth is on, about every ten seconds while the phone app is
  open: python3 has no Bluetooth access, so macOS always tells it "off".
- If a tap does nothing, a short message appears on the Mac and `~/.mac-remote/helper.log` gets a line
  starting with "bluetooth:" saying what was asked, what macOS answered, and what the state ended up
  being. If macOS kept Bluetooth as it was, switch Mac Remote on under System Settings > Privacy &
  Security > Bluetooth; the helper opens that page when access was refused.
- Switching Bluetooth off disconnects Bluetooth keyboards, mice and headphones from the Mac.

## Wake and fingerprint unlock

- The first icon at the top of the app wakes the Mac's screen (`caffeinate -u`, part of macOS). A sleeping
  screen ignores the arrow, Space and Return keys the helper presses, which is why this is its own button.
- To unlock with the phone's fingerprint, run `bash ~/Downloads/mac-remote-helper/install.sh --unlock`,
  type your Mac password twice (it goes into the Mac's Keychain and nowhere else), then within two minutes
  tap Settings > Set up fingerprint unlock in the app and touch the sensor.
- From then on the icon is a padlock while the Mac is locked: tap it, touch the sensor, and the helper
  types the password into the lock screen and presses Return. It never types it anywhere else.
- If the Mac asks whether python3 may control System Events, click Allow: that is the helper's second
  way of typing when the first is refused on the lock screen.
- Three failed unlocks in a row switch it off until you run the `--unlock` line again. Lines starting with
  "unlock:" in `~/.mac-remote/helper.log` say what happened; the password is never written there.
- A MacBook in deep sleep (lid closed, or long on battery) switches Wi-Fi off and cannot be reached.
- Remove it with `bash ~/Downloads/mac-remote-helper/install.sh --forget-unlock`.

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

## Files from the phone

The **Send files** icon on the remote (left of Settings) copies files you pick on the phone into
**Desktop/remote-media**. The first time a file arrives, macOS may ask whether **python3** may
access your **Desktop** folder: choose **Allow** and send again. If it never asks and the phone
says the Mac refused its Desktop folder, switch **Desktop Folder** on for python3 under System
Settings → Privacy & Security → Files and Folders, then restart the helper with
`launchctl kickstart -k "gui/$(id -u)/app.macremote.helper"`.

A file that arrives without an ending in its name (Android's photo picker sends `image-35204`) gets
the ending its contents call for, such as `.jpg`, `.png`, `.heic`, `.mp4` or `.pdf`, so it opens normally.

Existing files are never overwritten (`name 2.ext`), half-sent files are removed, and the log
records sizes only, never file names. Removing the helper leaves the folder and its files alone.
