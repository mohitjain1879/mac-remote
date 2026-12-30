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
