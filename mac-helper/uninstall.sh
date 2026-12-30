#!/bin/bash
# Stops the Mac Remote helper and removes it from this Mac.
LABEL="app.macremote.helper"
launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || true
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
rm -rf "$HOME/.mac-remote"
echo "Mac Remote helper removed."
