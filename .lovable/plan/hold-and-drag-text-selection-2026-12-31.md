# Hold-and-drag text selection

## Agreed behavior

Keep the touchpad simple, with no extra buttons:
- **Tap:** left-click, unchanged.
- **Double tap:** double-click, unchanged.
- **Slide immediately:** move the cursor, unchanged.
- **Hold briefly, then slide:** hold the Mac’s left mouse button and drag to select text.
- **Lift your finger:** release the mouse button; leave the selection in place without another click.
- **Hold still, then release:** right-click. Right-click happens on release rather than during the hold, so waiting longer never interrupts selection.

Start with a **350 ms hold** to prepare dragging, a **6-point movement threshold** to distinguish movement from finger jitter, and the existing **500 ms minimum** for a stationary right-click. Once ordinary cursor movement starts, that touch cannot turn into a selection merely because it lasts longer.

Position the Mac cursor at the start of the text before holding. This is a real mouse drag: it selects text where the Mac app supports selection, and can also drag objects elsewhere.

## Implementation order

1. **Recognize one-finger intent.** Replace the competing one-finger hold/movement behavior with explicit states for tap, cursor movement, ready-to-drag and dragging. Decide from hold time and movement, not from hold duration alone. Suppress tap, double-click and right-click after a selection drag. Keep two-finger scrolling, pinch zoom and three-finger swipes unchanged; adding fingers cancels selection and releases the mouse before another gesture proceeds.
2. **Make selection visible.** Change the existing touchpad label to “Slide to select” once the hold is ready and “Dragging” during selection. Restore “Slide to move” on release. Update the short gesture instructions and accessibility hint; keep the cursor-speed slider and header unchanged.
3. **Add real Mac dragging.** The helper currently posts ordinary movement and complete clicks; add authenticated drag-start, drag-movement and drag-end support with real left-button-down, left-mouse-dragged and left-button-up events. Preserve current cursor speed and screen-boundary handling.
4. **Make release reliable.** Keep drag commands ordered with pointer movement. Never discard the end command when the queue fills, and never replay a drag-start after a timeout. Release on finger lift, cancellation, leaving the touchpad or phone backgrounding. Add a Mac-side expiring drag session with lightweight renewal only while dragging, including stationary pauses, so a lost connection cannot leave the mouse held. Reject delayed commands from an ended session and release on helper shutdown. A failed drag must not turn into an ordinary click.
5. **Handle updates and document setup.** Report drag support in Mac status. An older helper keeps its existing touchpad controls but does not attempt selection; explain that it needs updating. Update both setup guides and provide a new versioned helper zip. The phone app also needs updating; use the existing Accessibility permission, with no new permission for selection.

## Verification

Add tests alongside the existing phone and Mac tests for:
- Quick tap, double tap and immediate cursor movement remain distinct.
- Hold then move starts selection once; jitter does not start it.
- Stationary long hold right-clicks only on release.
- A long pause before dragging never produces a right-click first.
- Release and cancellation end dragging without another click.
- Additional fingers cannot cause stray clicks or leave the mouse down.
- Command order, queue pressure, lost acknowledgements, expired sessions and delayed packets cannot leave or restart a held mouse button.
- Drag routes require the existing authentication and reject invalid input.

Check the running phone preview against a stand-in Mac for gesture commands and visible feedback. Check the phone simulator where available. Actual text highlighting, drag feel and Accessibility behavior must also be tried on the user’s real phone and Mac; simulated checks cannot confirm those.

## Technical details

Use the existing Expo gesture system and pointer queue; add no gesture package. Mirror drag commands and the capability flag in the phone’s command types and Mac helper routes. Use session identifiers and ordered sequence numbers for drag traffic, with an expiring Mac-side lease and guaranteed release handling. Coalesce drag movement only within the same active session; never across start/end boundaries.

No online service, stored-data changes or changes to volume, brightness, Bluetooth, wake/unlock or keep-awake are needed.
