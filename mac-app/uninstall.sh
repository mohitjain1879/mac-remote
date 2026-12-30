#!/bin/bash
# Stops the Mac Remote helper and removes it from this Mac.
LABEL="app.macremote.helper"
launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || true
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
rm -rf "$HOME/.mac-remote"
security delete-generic-password -a "$USER" -s "Mac Remote unlock" >/dev/null 2>&1 || true
tccutil reset Bluetooth app.macremote.bluetooth >/dev/null 2>&1 || true
echo "Mac Remote helper removed."
