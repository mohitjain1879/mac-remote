# Send files from the phone to the Mac

## What you will get

- A new **Send files** icon on the main screen, immediately left of Settings (after the touchpad and Bluetooth icons).
- Tapping it opens the phone's own file picker. Any kind of file can be chosen, and several at once.
- The chosen files are copied to the Mac into **Desktop/remote-media**. The Mac creates that folder the first time.
- While files are sending, the screen shows which file is going and how far along it is ("2 of 5 · 40%"), with a Cancel button. When finished it says how many arrived.
- The files stay on the phone; this copies, it does not move.

## Rules it follows

- **Mac must be reachable.** If the Mac is off, asleep or on another Wi-Fi, the icon is dimmed and nothing is sent or queued for later. If the Mac drops out mid-transfer, the remaining files stop and the screen says which ones did not arrive.
- **Nothing is overwritten.** A file whose name already exists in the folder is saved beside it as "name 2.pdf", "name 3.pdf" and so on.
- **No half files.** A file appears in the folder only once it has fully arrived; an interrupted or cancelled one is removed from the Mac.
- **Only into that folder.** The Mac keeps only the file's own name, so a file can never be written anywhere outside Desktop/remote-media.
- **Only your paired phone.** Sending needs the same 4-digit pairing as every other control.
- **Enough space.** The Mac refuses a file that would not fit on its disk and the phone says so.
- Files go one after another, so a large video does not block the remote: volume, brightness and the touchpad keep working during a transfer.

## What you will need to do afterwards

1. Install the new Mac helper (v16) the usual way.
2. Install the updated phone app. This one needs a fresh install, because the file picker is a new built-in part of the app.
3. The first time a file arrives, macOS may ask whether **python3** may access files in your **Desktop** folder. Choose **Allow**. If no question appears and files do not arrive, the setup guide will say where to switch it on (System Settings → Privacy & Security → Files and Folders).

## Not verified until you try it

- Whether macOS shows the Desktop question for the background helper or silently refuses. If it refuses, the fallback is a folder that needs no permission (for example `~/remote-media`) with a shortcut on the Desktop; I will only do that if you hit the problem.
- Transfer speed and very large files (several GB) on your Wi-Fi.

## Technical details

Mac helper (`mac-app/macremote.py`, standard library only)
- New authenticated route `POST /files/upload`: raw file bytes as the body, `Content-Length` required, file name in a percent-encoded `X-File-Name` header.
- Streams the body in chunks to a hidden `.<random>.part` file inside `~/Desktop/remote-media`, then renames it into place; removes the part file on short read, timeout or error. Handled outside the shared command lock, with its own longer socket timeout.
- Name handling: basename only, strip path separators, control characters and leading dots, cap length, fall back to "file"; collision check and rename done under a small lock.
- Rejects when `Content-Length` exceeds free disk space (HTTP 507) and replies with the saved name on success.
- `files: true` added to the status so the phone only offers sending to a helper that supports it; older helpers show "Update the Mac helper to send files".
- The log records the count and size of received files, not their names.
- Tests in `mac-app/test_pointer.py` (or a new test file): name sanitising, path traversal attempts, collisions, partial upload cleanup, wrong pairing code, not enough space.

Phone app (`expo/`)
- Add `expo-document-picker` (multiple selection, all types). Upload each file as a streamed body with `expo-file-system`, so large files are not loaded into memory; the exact upload call is checked against the installed SDK 58 package before use.
- `expo/lib/remote.ts`: `files?: boolean` in the status. `expo/lib/mac.ts`: `sendFile(pairing, file, onProgress, signal)` mapping 507 to a "Mac is out of space" failure.
- New `expo/lib/fileDrop.ts`: the ordered send loop (one at a time, progress, cancel, per-file result) kept free of UI so it can be tested with `bun test`.
- New `expo/components/FileDropButton.tsx`: the icon (44px target, dimmed when the Mac is unreachable or unsupported) and a small progress card with Cancel; result shown with the existing toast.
- `expo/app/index.tsx`: place the icon between Bluetooth and Settings.

Housekeeping
- Update both READMEs (use, the Desktop permission prompt, where files land), add a rule to `AGENTS.md` for the upload route, update the roadmap, and package `mac-remote-helper-v16.zip` in Files.
- Check in Quick view: picking several files sends them in order with progress, cancel stops and reports, an unreachable Mac sends nothing, and the header still fits at 360 wide. The real transfer to the Desktop folder can only be confirmed on your phone and Mac.
