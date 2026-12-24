# 0036. Contained shelf shadows with a smooth landing fade

## Context

ADR 0019 introduced two radial-gradient shelf shadows: a contact/cast shadow
under each book and an ambient shadow behind the packed row. In practice the
second gradient of each shadow was larger than its pseudo-element box, so the
browser cut it at the box edge and left a visibly half-clipped dark edge.
Dropping a grabbed book also showed a pop: the row ambient shadow faded in
over 160 ms, but the landed book's contact shadow switched on at full opacity in the
same frame the ghost disappeared.

## Options considered

1. **Remove the shelf shadows.** Consistent while dragging and landing, but
   discards the grounded look of ADR 0019.
2. **Enlarge the pseudo-elements until the gradients fit.** Risks hitting the
   shelf's `overflow: clip` on full rows and leaves the landing pop unchanged.
3. **Fit every gradient inside its box and fade the landing shadow in.**
   Chosen: keep both shadow layers, make each gradient reach full transparency
   before the box edge, and animate shelf shadows in over the same 280 ms as
   the shelf's opacity transition.

## Decision

Option 3.

- `.book::before` and `.shelf__books-track::before` use base gradients sized and
  positioned so `cx ± rx` and `cy ± ry` stay inside 0–100% of the box, with the
  last stop at `transparent 100%`. The contact shadow box also gets a little
  more horizontal overhang (left -8 px, right -14 px) to preserve its cast
  reach without clipping.
- Both shadows carry `transition: opacity 0.28s ease`.
- `.book-slot--lifted > .book::before` and
  `.book-slot--settling > .book::before` keep the contact shadow at opacity 0
  while the book is in the drag ghost or flying slot ghost. When the book lands,
  the shelf copy appears at once while the contact shadow fades from 0 to 1;
  the row ambient shadow fades in over the same duration.
- Supersedes the shadow geometry and timing in ADR 0019.

## Consequences

- Shelf shadows no longer have hard clipped edges on the wallpaper or plank.
- Placing a book no longer pops a contact shadow in; it fades in smoothly
  alongside the ambient shadow while the floating ghost's drop shadow fades
  out.
- `BookSpine.test.ts` asserts the contained radial-gradient bounds,
  full-transparency stops, transition timing and hidden settling shadow rule.
