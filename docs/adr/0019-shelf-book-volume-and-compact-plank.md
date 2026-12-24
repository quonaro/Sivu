# 0019. Shelf book volume without gaps: stronger camera, compact plank, layered shadows

## Context

ADR 0014 replaced per-book CSS 3D and drop-shadow filters with 2D projection
and a single cached contact-shadow gradient so scrolling stays on the
compositor. On screen the result read as flat: the 8°/5° camera showed only a
thin sliver of cover and pages, the shadow gradient was hidden behind the
opaque spine, and the plank (360px deep, ~31px visible top face) looked far too
deep for the phone shelves.

An attempt to reserve every book's full projected footprint (spine + receding
cover) as its slot width made all covers visible, but widened the gaps between
books and shrank shelf capacity. The user explicitly rejected gaps between
books and asked for a shallower plank, shadows on the backdrop behind the
books, and a slightly less horizontal camera turn.

## Decision

- **Keep books packed spine-to-spine.** `shelfSpineBox` and shelf capacity
  still use the real spine width; no extra slot width is reserved. Each book
  box is shifted by its projected left overhang (`--book-shift-x`) so the
  projected spine starts exactly at its slot edge without adding gaps.
- **Camera shared through `src/shelfCamera.ts`:** turn reduced to **10°**,
  pitch kept at **7°**, perspective 1800px. Books show more of the top page
  block and a wider cover edge on the last book / shorter neighbours while
  the row stays flush (`SHELF_TURN_DEG`, `SHELF_PITCH_DEG` re-exported from
  `shelf.ts`). The floating drag ghost keyframes use the same final angles.
- **Plank depth 160px** (`130px` behind the spines + `30px` front lip) instead
  of 360px; `SHELF_PLANK_DEPTH = 160`, projected right end
  `ceil(tan(10°) * 160) = 29px`, right row padding 39px, bottom row padding
  38px with the board `bottom: 14px` so the spines stand just behind the
  bright front lip instead of floating in the middle of the top face. The top
  face now projects to ~19.5px (`sin(7°)`), still deeper than the widest book
  cover at this angle, but much more compact. `shelfFitWidth` grows accordingly
  (324px at 393px viewport).
- **Bigger shelf books:** height scale `0.65` with `MIN_BOOK_H = 100` /
  `MAX_BOOK_H = 168`, spine thickness scale `0.7` with `MIN_SPINE_W = 16` /
  `MAX_SPINE_W = 48`, and larger fallback sizes for books without physical
  dimensions (20px spine, 140px tall). Cover depth follows the taller box
  (`MIN_BOOK_W = 60`, `MAX_BOOK_W = 160`); search-result thumbnails still fit
  their 62×84 box. Shelf capacity stays spine-width based (6 thick 28px books
  fit a 240px viewport's 171px shelf).
- **Matte books:** spine/cover/page shading was toned down to paper-like
  matte: faint diffuse spine band, no white bevel borders or bright page lip,
  darker paper-block tones and softer sheet lines.
- **Matte wooden shelf material:** removed the chrome-like white bevel/gloss
  lines and repeating vertical board joints, added warm matte grain layers on
  the front lip, top surface and end-grain right face, rounded edges, a soft
  drop shadow below/right of the board on the wallpaper, and warmer/lighter
  walnut and ebony palettes so dark finishes still read as wood.
- **Shadows without filters or geometric ghosts:**
  - `.book::before` draws the warm contact shadow on the plank extending past
    the visible cover edge (`rgb(32 16 5 / 55%)` and `24%`).
  - `.shelf__books-track::before` paints one soft radial ambient shadow behind
    the whole packed row, blending into the wallpaper and plank top. An earlier
    per-book outer `box-shadow` silhouette was removed because on the rightmost
    book it read as a translucent ghost slab and made books look airborne.
  - Spine edge shading is stronger, with a cylindrical highlight band, dark
    back edge and vertical bevel highlight/darkening.
- **Rounded, less sharp books:** projected faces get rounded corners (spine
  `4px 4px`, cover `3px 9px 9px 3px`, pages `2px`), bevel/hinge shading layers
  on the spine (`::after`) and cover (`::after`), and subtle sheet-edge lines
  across the barely-foreshortened page-block thickness axis. Still no
  per-book filters or CSS 3D layers.
- Tests updated for the 10°/7° projection bounds, prefilter strip widths,
  reduced plank padding/fit width, new shadow rules, and shelf capacity
  expectations (7 thick 22px books fit a 240px viewport's shelf).

## Consequences

- Books stay tightly packed; volume comes from the turned top/cover faces,
  shaded spine edges and the two shadow layers instead of spacing.
- Shelf rows are shallower and hold slightly more books per row, while the
  shelf still never scrolls horizontally (ADR 0013, ADR 0016).
- No per-book `filter`, `perspective` or `preserve-3d` layers are introduced;
  the scroll performance profile of ADR 0014 is preserved.
- Supersedes the camera angles and plank depth recorded in ADR 0014 and
  ADR 0016. Drag ghost shadows still use `drop-shadow` for the single lifted
  book.
