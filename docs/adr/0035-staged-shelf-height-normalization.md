# 0035. Staged shelf height normalization during drag

## Context

Shelf rows size themselves to their tallest book. While a book was dragged,
inserting its hidden slot into the hovered shelf and moving it on drop changed
row heights immediately, so shelves below shifted under the pointer and the
settling drag ghost could move with them.

## Options considered

1. **Keep reactive row heights.** Simplest, but every hover/drop over a shelf
   with a different book height jumps the rows and the drop target.
2. **Lock every shelf to the tallest possible row height on grab, then wait
   after the book lands before normalizing.** The layout is stable for the
   whole drag/settle, at the cost of a temporary expansion and a short collapse.
3. **Use one fixed shelf row height everywhere.** Stable, but wastes a lot of
   vertical space for smaller books.

## Decision

Option 2.

- `shelfExpandedRowHeight(scale)` in `shelf.ts` returns the row height needed by
  the tallest clamped book (`MAX_BOOK_H`) plus the 18px/38px row padding.
- `LibraryView` sets `shelvesExpanded` in `beginDrag()` and passes it through
  `CabinetPanel` to every `ShelfRow`. While expanded, `ShelfRow` sets that
  `min-height` on `.shelf__row` and adds `shelf-wrap--expanded`.
- After the dropped ghost finishes landing (`finishDrop`), or after a release
  that has no settle animation, `LibraryView` waits 250 ms before clearing
  `shelvesExpanded`. A new grab cancels the pending normalization timer.
- `useSmoothHeight` continues to tween the expansion and the final collapse.

## Consequences

- Row heights never change during a drag, hover, drop or ghost flight; shelves
  normalize only after the staged pause.
- The temporary expansion is based on the scale tier, so it also works on the
  wide responsive layout.
- Tests cover the expanded height helper and the grab/land/delay/normalize
  sequence in `LibraryView.test.ts`.
