# 0038. Larger shelf books and cabinet-fitted dense shelf rows

## Context

On phone-width shelves (base scale 1) books rendered from the 0.65 height
scale were small relative to the plank and screen: a 200 mm trade paperback
was 130 px tall with a 23.4 px spine, and most shelves looked sparse
horizontally. The fixed row height was sized for the global tallest clamped
book (`MAX_BOOK_H = 168` plus 56 px padding = 224 px), so a cabinet whose
books were 150–180 mm tall left a large empty band above its books and between
planks. The user asked for larger books and denser shelves.

## Options considered

1. **Only increase the vertical scale.** Books get bigger, but rows also grow
   with `MAX_BOOK_H` and the empty band above shorter books stays or grows.
2. **Scale the whole shelf with CSS transforms or zoom.** Rejected in ADR 0020
   for the same reasons: hit-testing, drag ghosts, 2D projection and capacity
   would diverge.
3. **Larger display scale, bounded height, and per-cabinet row height. Chosen.**
   Books grow ~38% at base scale, the clamped maximum is kept moderate, and
   each cabinet's rows size to the tallest book that cabinet actually holds
   instead of reserving room for formats it does not contain.

## Decision

- **Bigger base book size:** `SHELF_BOOK_HEIGHT_SCALE` `0.65 → 0.9`,
  `MIN_BOOK_H` `100 → 136`, `MAX_BOOK_H` `168 → 200`. A default 200 mm book
  is now 180 px tall (32.4 px spine, 118.8 px cover depth); physical ratios
  and the single uniform scale per book are unchanged (ADR 0025).
- **Wide-screen scale tiers retuned** to `1` below 1100 px, `1.15` from 1100,
  `1.28` from 1600 and `1.42` from 2100, so wide panels stay larger than
  phones without doubling the base growth.
- **Denser rows:** row padding top/bottom `18/38 → 12/36 px` and
  `.shelf-wrap` bottom margin `12 → 8 px`.
- **Cabinet-fitted fixed row height:** `shelfRowHeight(scale, books)` takes
  the cabinet's books and uses the tallest clamped displayed height among them
  plus 48 px padding; an empty cabinet falls back to the default paperback
  height. `CabinetPanel` computes one `rowHeight` from all books in the
  cabinet (plus an incoming drag ghost when that cabinet is its drop target)
  and passes it to every `ShelfRow`, so rows within a cabinet keep a constant
  rhythm that never reacts to filters, drag reordering or empty shelves, while
  far shorter cabinets no longer reserve room for absent giant books.
  Supersedes the global-maximum rule of ADR 0037.
- **Spine typography scaled with the larger books:** spine title 10→13 px,
  author 8→10 px, cover title 11→14 px, with matching paddings/gaps/ornament
  insets, still multiplied by `--book-scale` for wide tiers.
- **Tests:** updated shelf box/capacity/row-height expectations for the new
  scale, row padding, dense per-cabinet row heights and new capacity counts
  (36 px base spine for 40 mm thick books, 41.4 px at 1.15× wide scale), plus
  BookSpine, LibraryView, BookSheet and store tests.

## Consequences

- Books are visibly larger on every width while spines stay proportional;
  phones fit fewer per row (about 9 thick 40 mm books at 393 px instead of 12)
  and existing overfull shelves reflow into continuation shelves as before.
- Shelves are denser: a 224 px row now holds 176 px-tall books instead of
  130 px books at 224 px, and cabinets with only shorter books get shorter
  rows. Vertical spacing within a cabinet remains fixed across interactions.
- Drag ghosts across cabinets still fit because the target cabinet's row
  height accounts for the dragged book while it is over that cabinet.
