# 0006. Face-out 3D books on the shelf

## Context

The library shelf showed only narrow generated spines, so downloaded/Open
Library front covers were invisible there and every shelf looked like a row of
flat color strips. The user wants to see the covers ("корочки") and wants the
books to read as 3D objects.

## Options considered

1. **Restore cover-as-spine fallback.** Shows some artwork but a front cover
   cropped into a 14–40 px vertical strip reads badly and is not 3D.
2. **Three.js shelf scene.** Real 3D, but a scene per shelf means multiple WebGL
   contexts, a second render pipeline next to the single-book preview, and
   re-implementing drag/reorder/click/scroll that the DOM rows already handle.
3. **CSS 3D face-out book boxes in the DOM shelf.** **Chosen.** Each shelf book
   becomes a `preserve-3d` hardcover box with a front cover, left spine, right
   page edge and back board, rotated slightly in perspective; hover/active
   lifts and turns it. The existing shelf scroll, drag/drop and click flow stay
   untouched.

## Decision

- `BookSpine.vue` renders the 3D box:
  - front face = `book.cover` photo, or a generated cover from `spinePalette`
    with title/author when there is no cover;
  - spine face = `book.spine` photo, or the generated palette with accent bands;
  - page edge (right) and back board complete the box and give it thickness.
- `shelfBookBox(pages, size)` in `src/shelf.ts` maps the physical millimetre
  dimensions to display width/height/depth in px, clamped to 44–118 px wide,
  78–132 px high and 5–16 px thick; books without `size` fall back to a
  page-count estimate.
- `.shelf__books` provides `perspective`, wider gaps and top padding so the
  rotated boxes and hover lift fit; the row still scrolls horizontally.
- Clicking a book still opens the book sheet, and the sheet's tappable preview
  still opens the WebGL `Book3D` viewer for the detailed rotatable model.
- The floating drag ghost reuses `BookSpine` with an extra rotated pose.

## Consequences

- Every demo book's Open Library cover is visible on the shelf, including
  books with different trim sizes; scanned spine photos still appear on the
  spine face when present.
- No extra WebGL renderer or texture budget is needed for 40 books; rendering
  stays DOM/CSS and works in the jsdom tests.
- Covered by `src/components/BookSpine.test.ts`, `src/shelf.test.ts` and the
  existing `ScanView`/`Book3D` preview tests.
