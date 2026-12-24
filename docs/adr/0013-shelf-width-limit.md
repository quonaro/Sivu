# 0013. Shelf width limit without horizontal scrolling

## Context

A cabinet shelf can hold more books than fit in the phone viewport. Previously the
shelf grid item expanded to the full max-content width of its books and the wooden
plank was absolutely positioned against the viewport-sized shelf; the shelf row also
had horizontal overflow scrolling. The user wants the number of books limited by
the actual shelf width, leaving a small gap before the shelf edge, and explicitly
does not want the shelf to scroll horizontally.

## Options considered

1. **Fixed book count per shelf.** Simple, but ignores real spine thickness and
   screen width, so thin paperbacks leave huge gaps while thick tomes overflow.
2. **Horizontal scrolling / widened shelf board.** Rejected: the shelf must stay
   put and never pan sideways.
3. **Width-based capacity plus reflow into continuation cabinets.** **Chosen.**
   Capacity is the sum of real spine widths (the same `shelfSpineBox` values
   rendered on the shelf) against the usable row width. Adding or moving a book
   onto a shelf without room is rejected; existing overfull shelves are split
   into continuation cabinets (`reflowOverflowingShelves`) so nothing is clipped.

## Decision

- `shelf.ts` owns the pure capacity helpers: `shelfFitWidth(viewportWidth)` subtracts
  the shelf and row paddings (10px sides + 10px left row padding and a right
  padding that reserves the plank's projected right end plus a gap, see ADR 0016,
  leaving books just short of the plank front edge), `shelfBooksWidth(books)` sums spine widths,
  `shelfHasRoom(books, candidate, availableWidth)` decides whether a book fits,
  and `shelfRows(books, availableWidth)` groups an overfull shelf into rows for
  continuation cabinets.
- `store.canPlaceBookOnShelf` checks the shelf's books against the fit width from
  `document.documentElement.clientWidth` (falling back to `window.innerWidth`).
  `addBook` returns `null` and toasts `shelf.full` when the shelf is full;
  `moveBook` returns `false` with the same toast when moving onto a full shelf,
  while reordering inside the same shelf stays allowed.
- `LibraryView` blocks drag-drops onto a full shelf before starting the landing
  animation, `BookSheet` reverts its cabinet select on a rejected move, and
  `ScanView` keeps the confirm form intact when saving is rejected. Removing a
  cabinet uses a forced move and then reflows so books can never be stranded.
- `.shelf__books` uses `overflow: clip` (no horizontal scrolling and no JS shelf
  auto-scroll), and `.shelf__row` is fixed at `width: 100%`; `.shelf__plank` is a
  child of the row and therefore stays fixed to the shelf width.

## Consequences

- The shelf never scrolls or widens horizontally; its wooden plank always spans
  the visible shelf width.
- New books only land on a shelf when their spine fits within the shelf width
  with the existing padding gap.
- Legacy overfull shelves are re-split into continuation cabinets on load/resize
  instead of being clipped or made scrollable.
- Covered by `src/shelf.test.ts`, `src/store.test.ts`,
  `src/views/LibraryView.test.ts`, `src/views/ScanView.test.ts` and
  `src/components/BookSheet.test.ts`.
