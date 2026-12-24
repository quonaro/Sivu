# 0021. Book context menu on extra-long press with return flight

## Context

Long-pressing a shelf book lifts it into the drag ghost after `LONG_PRESS_MS`
(380 ms), while moving the finger drags it between shelves and a tap opens the
book sheet. Hold is still the only touch gesture free for more actions, and the
browser context menu is disabled app-wide (`src/contextMenu.ts`).

A second, longer hold should open a context menu for the grabbed book. Simply
dropping the drag state would make the lifted book vanish/teleport back to its
slot, unlike the normal release flight (`startDropSettle`).

## Decision

- Keep the existing grab at 380 ms. Schedule a menu timer at
  `LONG_PRESS_MS + MENU_HOLD_MS` (380 + 560 = 940 ms) on pointerdown for every
  pointer type.
- Any movement past `DRAG_SLOP`, scrolling takeover, pointerup or pointercancel
  clears the menu timer, so dragging and scrolling keep working unchanged.
- When the timer fires, clean up the press/drag listeners, set
  `suppressClick`, and open `BookContextMenu` in the shared `Modal` (bottom
  sheet on phones, centred card on wider screens).
- If the book was already lifted, start the same `startDropSettle` flight used
  by release, returning the ghost to the book's source shelf/index (no
  `moveBook` call). Reduced-motion users skip the flight.
- The menu offers: open the book sheet, change status (`want` / `reading` /
  `finished`), and delete with a second-tap confirmation.

## Consequences

- Extra-long press is discoverable on touch and also works with a held mouse
  press; dragging by movement never pops the menu.
- The menu lives in `src/components/BookContextMenu.vue` with i18n keys
  `book.open` and `book.status`; the return animation reuses the existing
  drop-settle slots/ghost CSS.
- Lifting a book on a status-filtered tab still warns instead of dragging, but
  the longer hold can open the menu because it requires no move.
