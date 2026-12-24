# 0016. Keep the 3D shelf plank's right end inside the clipped shelf

## Context

The wooden shelf plank is a fixed-camera 2D projection (ADR 0014): its front
lip is a horizontal box from `left: 2px` to `right: 2px` of the shelf row, while
its top face is sheared right by `tan(8deg) * 360px ≈ 50.60px` and its right
end face projects another `360px * 0.13917 ≈ 50.10px` to the right. Both faces
therefore overhang the plank box by ~50.60px on the right, which is clipped by
`.shelf__books { overflow: clip }`. On screen the shelf looked cut off on the
right, with its right end face missing.

## Options considered

1. **Let the plank overflow the row / remove clipping.** Rejected: the shelf
   must stay inside the viewport and never scroll horizontally (ADR 0013);
   overflow would still be cut by the screen edge.
2. **Shrink the plank depth so the overhang is small.** Rejected: the deep top
   surface is intentional so the board reads deeper than the books; a small
   depth also looks wrong.
3. **Reserve the projected overhang inside the row and capacity math.**
   **Chosen.** The plank is narrowed on the right by `SHELF_PLANK_END` (51px)
   plus its 2px inset, and the row's right padding additionally leaves the
   same 8px gap before the front edge that the left side has.

## Decision

- `shelf.ts` exposes `SHELF_PLANK_DEPTH = 360`, `SHELF_PLANK_INSET = 2`,
  `SHELF_PLANK_END = ceil(tan(SHELF_TURN_DEG) * SHELF_PLANK_DEPTH) = 51` and
  `SHELF_ROW_PADDING_RIGHT = inset + end + 8 = 61`. `shelfFitWidth` therefore
  reserves 91px total (`2 * 10` shelf sides + `10` left + `61` right), e.g.
  302px at a 393px viewport. Reflow/splitting capacity stays in lockstep.
- `.shelf` defines the shared plank projection custom properties
  (`--plank-back`, `--plank-front`, `--plank-depth`, `--plank-inset`,
  `--plank-end`, `--plank-books-gap`). `.shelf__plank` uses
  `right: calc(var(--plank-inset) + var(--plank-end))` and `.shelf__row` uses
  matching right padding. The plank's front face is narrower, but the full
  projected board (front + top + right end) now fits inside the shelf clip with
  a margin and stays centered within the original shelf footprint.

## Consequences

- The right end face of the wooden plank is visible instead of being cut off,
  including on the narrowest phone viewport.
- Behind the scenes the shelf holds slightly fewer books per row (the capacity
  shrinks by the 51px end overhang) and overfull rows split into an extra shelf
  in the same cabinet as before.
- Covered by `src/shelf.test.ts` (fit-width constants) and
  `src/views/LibraryView.test.ts` (CSS padding/inset match the TS constants).
