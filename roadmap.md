# Current work

- [x] Add authenticated Mac pointer actions and tests.
- [x] Add full-screen button and touchpad screen with exclusive gestures.
- [x] Check phone layout, command ordering, reconnection, and existing controls in Quick view.
- [x] Package the updated Mac helper; v5 is saved in Files.
- [x] Cursor speed slider, pinch zoom and phone keyboard on the touchpad; helper v6 saved in Files.
- [ ] Pinch zoom and typing on the real phone and Mac — waits on the user installing helper v6 and the updated app.
- [x] Real Mac/phone pointer check (user confirmed it works) — waits on the user's updated helper and phone installation. Android simulator could show setup but could not open the touchpad without pairing.
- [x] Bluetooth switch between the touchpad and Settings icons; helper v7 saved in Files.
- [x] Bluetooth switch now reports what macOS answered, re-checks before failing, and the Mac message dismisses itself; helper v8 saved in Files.
- [x] Bluetooth switching moved into a small "Mac Remote" app so the Mac asks for Bluetooth access; helper v9 saved in Files.
- [x] Bluetooth state is now read through the "Mac Remote" app too (python3 always saw "off", so every tap asked for "on"); helper v10 saved in Files.
- [ ] Bluetooth switch on the real Mac — waits on the user installing helper v10.
- [x] GitHub layout: Mac folder renamed to `mac-app/`, root README with full setup guide.
- [x] Two-finger scroll and three-finger swipes (up, left, right) on the touchpad; helper v11 saved in Files.
- [ ] Scroll and swipes on the real phone and Mac — waits on the user installing helper v11 and the updated app.
- [ ] APK on GitHub — waits on the user downloading it with Install and adding it to the repo's Releases.
- [x] Wake icon and fingerprint unlock (password in the Mac's Keychain, phone key behind its fingerprint); helper v12 saved in Files.
- [ ] Wake and fingerprint unlock on the real phone and Mac — waits on the user installing helper v12 and the new phone app, then running `install.sh --unlock`. Unverified: that macOS accepts typed keys on the lock screen, and that the Mac stays reachable while locked.

- [x] Keep-awake controller, explicit commands, and shared green switch with compact headers.
- [x] Verify keep-awake tests and Quick view, update both guides, and package helper v13.
- [ ] Real Mac keep-awake/display and battery check — waits on installing helper v13 and the updated phone app.

- [x] Hold-and-drag selection, stationary hold-release right-click and safe mouse release.
- [x] Selection tests (50 phone, 41 Mac), Quick view gesture/layout checks, setup guides and helper v14.
- [ ] Text selection on the real phone and Mac — waits on installing the updated helper and phone app.

- [x] Tap opening the right-click menu: right-click hold raised to 0.8s, Mac clicks ignore leftover Ctrl/Cmd; helper v15 saved in Files.
- [ ] Confirm on the real phone and Mac that a tap left-clicks and hold-then-drag selects — waits on installing helper v15 and the updated phone app.

- [x] Tap, hold and select made dependable: 0.4s "Ready to select" with a vibration, right-click only when the hold was seen while the finger was down, and the touchpad shows which click it sent (phone app only; helper v15 unchanged).
- [ ] Confirm on the real phone that a tap shows "Click sent" — if it does and the Mac still opens a menu, the cause is on the Mac.

- [x] Send files: icon left of Settings, any files, several at once, into the Mac's Desktop/remote-media; helper v17 saved in Files (adds the missing file ending to photos named without one).
- [ ] Send files on the real phone and Mac — waits on installing helper v17 and the updated phone app (files should now keep the phone's names). Unverified on the real Mac: that photos now open, and whether macOS asks for Desktop access for the background helper.

- [x] Mac Remote in the phone's Share list: any file, one or several, sent to Desktop/remote-media as soon as the app opens (phone app only; helper v17 unchanged).
- [ ] Sharing on the real phone — waits on installing the updated phone app. Unverified: that the Android build accepts the new share code, and that files from every app can be read.

- [x] Nearby Mac discovery with code pairing and always-visible manual fallback.
- [x] Discovery tests (73 phone, 55 Mac), Quick view/manual and isolated discovery fixtures, Android configuration generation, setup guides and helper v18.
- [ ] Real Android/Mac discovery on Wi-Fi and hotspot — first real try found no Mac; phone search made more tolerant and helper v19 logs its announcement. Waits on the user's `dns-sd -B _macremote._tcp` result and a retry with helper v19 and the updated phone app. Native Android compilation and real OS permission/discovery behavior remain unverified; this sandbox has no Android build toolchain.
