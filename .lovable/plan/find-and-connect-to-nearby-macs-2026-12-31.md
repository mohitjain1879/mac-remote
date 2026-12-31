# Find and connect to nearby Macs

## Goal
Replace first-time address entry with nearby Mac discovery. Selecting a Mac asks for its four-digit code before connecting. Manual address-and-code entry remains available at all times.

## Confirmed starting point
- The phone app uses Expo SDK 58 and currently opens `PairForm` when no pairing is saved. Settings also uses that form.
- `PairForm` already validates the address and code by requesting authenticated Mac status before saving the connection.
- The Mac helper serves local HTTP on port 8765 by default. Its main lifecycle has cleanup for held drags and keep-awake.
- No discovery implementation is present in the inspected phone configuration or helper lifecycle.

## User flow
1. With no saved connection, show “Find your Mac” and a brief explanation that discovery looks for Macs running Mac Remote on the same Wi-Fi or phone hotspot. Continue starts discovery and requests OS permission only when required.
2. Show “Looking for Macs” and populate a list as devices are resolved. Each row shows the Mac's name; disambiguate identical names with their address.
3. Selecting a Mac opens code entry with the selected Mac visible. The address is filled automatically; the user enters the four-digit code shown on the Mac. Connect checks the code with the existing authenticated status request and saves only a successful connection.
4. At the bottom of discovery, always show **“Can't find your device?”**, whether the list is empty, scanning, or contains Macs. It opens the existing manual address-and-code form, with Back returning to discovery.
5. After a bounded scan of about ten seconds with no results, or after a discovery failure, explain that no Mac was found and offer **Enter address manually** and **Try again**. Do not silently substitute guessed addresses or fake devices.
6. If access is denied or the installed app lacks discovery support, show the reason and the same manual fallback. If the OS also blocks manual local connections, explain that local-network access must be enabled; do not imply manual entry bypasses permission.
7. Existing saved connections continue opening directly to the remote. Settings offers discovery to choose a Mac and retains manual editing and fingerprint-unlock setup. Cancel never replaces the existing pairing.

## Implementation order
### 1. Mac announcement
- Advertise only helpers that are actually listening, with the Mac name, service port and protocol version under a dedicated `_macremote._tcp` Bonjour service.
- Use macOS's built-in DNS-SD library through Python's standard-library `ctypes`, avoiding extra installations and parsing diagnostic command output.
- Keep registration owned by the helper, release it on exit, and tolerate announcement failures without stopping manual control.
- Never advertise the pairing code, unlock key, password, files, or control status.

### 2. Android discovery
- Add a small native bridge to Android's `NsdManager`, generated and registered by an Expo configuration plugin, with no extra third-party discovery package.
- Discover only `_macremote._tcp`, resolve names to usable local addresses and ports, deduplicate results, and remove lost services.
- Bound resolution work and ignore stale callbacks after a new scan or leaving setup. Stop listeners on leaving the screen or backgrounding the app.
- Support the phone acting as hotspot host where Android permits local discovery; retain manual entry for multicast-blocking networks.
- Check the generated Android target SDK before choosing permissions. Follow Android's local-network rules rather than requesting Bluetooth or location access for this feature. Below target SDK 37, do not request a permission the OS does not require; for target SDK 37+, declare and request `ACCESS_LOCAL_NETWORK` as documented.
- Keep native discovery behind availability checks so an older installed phone app does not crash. The web/unsupported-platform adapter reports discovery unavailable and provides manual setup; it must not pretend to scan.

### 3. Pairing screens
- Add the discovery and selected-Mac code-entry views in the existing phone app structure, retaining its dark appearance, scrolling and at-least-44px touch targets.
- Reuse existing address/code normalization, error messages and authenticated connection checks for both paths.
- Preserve entered values on validation errors and keep scanning callbacks from overriding manual entry or a selected Mac.
- Treat discovered names and metadata as untrusted. Never connect, save a pairing, send commands, or transfer files merely because an announcement appeared.

### 4. Verification
- Add phone tests for deduplication, invalid service records, stale callbacks, selected-address construction, failed code validation and saving only after authentication.
- Add Mac tests for announcement contents, correct configured port, registration failure and cleanup.
- Check Quick view at 390×844 using controlled discovery fixtures: populated list, no results, failure, denied/unavailable access, wrong code, successful pairing, and the always-visible manual link. Fixtures remain test-only.
- Run the existing phone and Mac tests, phone lint and both phone type checks.
- Validate native plugin generation and compilation where available. Real Bonjour discovery, OS permission prompts and hotspot discovery need an Android phone and Mac on the same network; explicitly report anything not exercised. Quick view alone cannot prove these work.

### 5. Delivery
- Update the root and Mac guides with discovery setup, permissions when applicable, manual fallback, and home-Wi-Fi/hotspot troubleshooting.
- Produce a new versioned Mac helper zip in Files, because the helper gains Bonjour announcements.
- Explain that the updated phone app must be reinstalled to include native discovery.

## Scope and limits
- No online service, internet relay, Bluetooth discovery, or extra Mac dependencies.
- No automatic switching between Macs or silent address-change reconnection in this change. Existing saved connections remain unchanged; discovery can be reopened to select the Mac again.
- Discovery cannot overcome Wi-Fi isolation, blocked multicast, a sleeping Mac or a stopped helper. Manual entry helps only when direct local communication is still possible.
- The existing four-digit pairing remains the connection check; discovery is convenience, not stronger authentication.

## Technical references
- Android NSD uses DNS-SD/mDNS and asynchronous discovery/resolution: https://developer.android.google.cn/develop/connectivity/wifi/use-nsd
- Android's target-SDK-dependent local-network permission requirements: https://developer.android.google.cn/privacy-and-security/local-network-permission
- macOS DNS-SD tools document registration and recommend library APIs rather than script parsing: http://www.manpagez.com/man/1/dns-sd/
