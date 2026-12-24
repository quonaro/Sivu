# 0037. Fixed equal shelf row height

## Context

ADR 0035 staged shelf height changes: rows kept their content-driven heights,
expanded to the tallest book on grab, and normalized 250 ms after a drop. That
removed mid-drag jumps, but shelves still changed spacing between gestures and
an empty or short shelf sat closer to its neighbours than a tall shelf.

## Options considered

1. **Keep staged adaptive heights.** Stable during drag, but spacing still
   varies with contents and shelves visibly expand/collapse per gesture.
2. **Give every shelf one fixed row height sized for the tallest book.**
   Contents no longer influence vertical layout at all; shelves always keep the
   same distance, at the cost of extra empty space above small books.
3. **Use a shorter fixed row height and let tall books overflow.** Rejected:
   tall books would clip or overlap the shelf above.

## Decision

Option 2.

- `shelfRowHeight(scale)` in `shelf.ts` returns the tallest clamped book height
  (`MAX_BOOK_H`) plus the 18px/38px row padding.
- Every `ShelfRow` always applies that height as an inline `min-height` on
  `.shelf__row`, independent of the shelf's books.
- The drag-time expansion flag, normalization delay timer and `expanded` prop
  from ADR 0035 are removed. `useSmoothHeight` remains for scale changes.

## Consequences

- All shelf planks are separated by the same vertical distance on a given
  scale tier, including empty shelves and shelves with only small books.
- Filtering, adding, removing and dragging books never changes row heights.
- Supersedes ADR 0035.
