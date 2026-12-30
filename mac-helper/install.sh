#!/bin/bash
# Installs the Mac Remote helper so it starts by itself every time you log in.
set -e

HERE="$(cd "$(dirname "$0")" && pwd)"
DIR="$HOME/.mac-remote"
LABEL="app.macremote.helper"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"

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

echo
echo "Type these into the Mac Remote app on your phone:"
echo "  Address:  ${IP:-(not on Wi-Fi: connect, then run this again)}"
[ -n "$NAME" ] && echo "            (if that ever stops working, try $NAME.local)"
echo "  Code:     $CODE"
