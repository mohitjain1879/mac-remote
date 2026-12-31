#!/bin/bash
# Installs the Mac Remote helper so it starts by itself every time you log in.
set -e

HERE="$(cd "$(dirname "$0")" && pwd)"
DIR="$HOME/.mac-remote"
LABEL="app.macremote.helper"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"

if [ "$1" = "--forget-unlock" ]; then
  security delete-generic-password -a "$USER" -s "Mac Remote unlock" >/dev/null 2>&1 || true
  [ -f "$DIR/macremote.py" ] && /usr/bin/python3 "$DIR/macremote.py" --unlock-forget
  echo "Fingerprint unlock removed: the saved password and the phone's registration are gone."
  exit 0
fi

if ! xcode-select -p >/dev/null 2>&1; then
  echo "macOS needs Apple's Command Line Tools first. A window will open: click Install,"
  echo "wait for it to finish, then run this command again."
  xcode-select --install || true
  exit 1
fi

mkdir -p "$DIR" "$HOME/Library/LaunchAgents"
cp "$HERE/macremote.py" "$DIR/macremote.py"

cat > "$PLIST" <<PLIST_END
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/bin/python3</string>
    <string>$DIR/macremote.py</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$DIR/helper.log</string>
  <key>StandardErrorPath</key><string>$DIR/helper.log</string>
</dict>
</plist>
PLIST_END

# Bluetooth: macOS only lets something with its own entry under Privacy & Security > Bluetooth switch
# Bluetooth, so build a tiny "Mac Remote" app for that. It is rebuilt only when its code changes,
# because a rebuilt app has to be allowed again.
APP="$DIR/Mac Remote.app"
BIN="$APP/Contents/MacOS/mac-remote-bluetooth"
if [ ! -x "$BIN" ] || ! cmp -s "$HERE/bluetooth.m" "$APP/Contents/Resources/bluetooth.m"; then
  rm -rf "$APP"
  mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
  cat > "$APP/Contents/Info.plist" <<APP_END
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key><string>mac-remote-bluetooth</string>
  <key>CFBundleIdentifier</key><string>app.macremote.bluetooth</string>
  <key>CFBundleName</key><string>Mac Remote</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSUIElement</key><true/>
  <key>NSBluetoothAlwaysUsageDescription</key><string>Mac Remote switches this Mac's Bluetooth on and off from your phone.</string>
</dict>
</plist>
APP_END
  if cc -fobjc-arc -O1 -o "$BIN" "$HERE/bluetooth.m" \
       -framework Foundation -framework CoreBluetooth -framework IOBluetooth 2>"$DIR/bluetooth-build.log"; then
    cp "$HERE/bluetooth.m" "$APP/Contents/Resources/bluetooth.m"
    codesign --force --sign - "$APP" >/dev/null 2>&1 || true
  else
    rm -rf "$APP"
    echo "Could not build the Bluetooth switch (details in $DIR/bluetooth-build.log)."
    echo "Everything else works; only the Bluetooth icon will not switch."
  fi
fi

launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"

CODE="$(/usr/bin/python3 "$DIR/macremote.py" --show-code)"
IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)"
NAME="$(scutil --get LocalHostName 2>/dev/null || true)"

sleep 1
if curl -s -m 3 -H "X-Pair-Code: $CODE" "http://127.0.0.1:8765/status" >/dev/null; then
  echo "The helper is running."
else
  echo "The helper did not start. See $DIR/helper.log"
fi

if [ -d "$APP" ]; then
  echo
  echo "If the Mac asks whether \"Mac Remote\" may use Bluetooth, click Allow."
  ASK="$DIR/bluetooth-ask.txt"
  rm -f "$ASK"
  open -W -n -a "$APP" --args ask "$ASK" >/dev/null 2>&1 || true
  case "$(cat "$ASK" 2>/dev/null)" in
    *allowed) echo "Bluetooth: allowed. The Bluetooth icon in the app can switch it." ;;
    *denied)  echo "Bluetooth: not allowed. Switch Mac Remote on under System Settings > Privacy & Security > Bluetooth."
              open "x-apple.systempreferences:com.apple.preference.security?Privacy_Bluetooth" >/dev/null 2>&1 || true ;;
    *)        echo "Bluetooth: no answer yet. Tap the Bluetooth icon in the app and click Allow on the Mac." ;;
  esac
  rm -f "$ASK"
fi

echo
echo "On the phone, tap Continue on Find your Mac, select this Mac, and enter the code."
echo "If it is not listed, tap Can't find your device? and enter the address and code below:"
echo "  Address:  ${IP:-(not on Wi-Fi: connect, then run this again)}"
[ -n "$NAME" ] && echo "            (if that ever stops working, try $NAME.local)"
echo "  Code:     $CODE"

if [ "$1" = "--unlock" ]; then
  echo
  echo "Fingerprint unlock"
  echo "Type the password you use to unlock this Mac (nothing shows while you type), then once more."
  echo "It is saved in this Mac's Keychain. It is never sent to the phone."
  if security add-generic-password -U -a "$USER" -s "Mac Remote unlock" -T /usr/bin/security -w \
     && /usr/bin/python3 "$DIR/macremote.py" --unlock-window; then
    echo
    echo "Saved. Within the next two minutes, on the phone:"
    echo "  open Mac Remote, tap the Settings icon, then \"Set up fingerprint unlock\" and touch the sensor."
    echo "If the Mac then asks whether python3 may control System Events, click Allow."
    echo "To remove it later:  bash $HERE/install.sh --forget-unlock"
  else
    echo "The password was not saved, so fingerprint unlock is not set up. Run this again to retry."
  fi
fi
