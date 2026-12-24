# 0010. Anisotropic prefilter for shelf book cover edges

## Context

Shelf books are CSS 3D boxes turned slightly (`--shelf-turn: 8deg`, pitch
`5deg`). Their front cover faces are rotated 90° to the spine, so at rest a
~50–120 px cover image projects into a ~8–16 CSS px wide strip beside the
spine while keeping its full height. CSS 3D compositing samples layers with
bilinear filtering only: no mipmaps, no anisotropic filtering. The cover art
was therefore minified ~10x horizontally, producing stair-step edges and
shimmer while neighbours slide or the drag ghost follows the pointer. The
page-block top face had the same problem with its 1–2 px gradient stripes.

## Options considered

1. **Drop cover photos from shelf edges.** Removes the alias, but the shelf
   loses the sliver of real cover art that makes the standing books look real.
2. **Move shelf books to WebGL.** WebGL supports anisotropic filtering, but
   the shelf is deliberately DOM/CSS so hit-testing, accessibility, long-press
   drag and FLIP transitions stay native; a WebGL shelf is out of scope.
3. **CSS-only blur/scale tricks.** Blur softens the spine too and still lacks
   a mip/anisotropic equivalent for `preserve-3d` faces.
4. **Bake an anisotropically prefiltered strip in canvas.** Downscale the
   cover only across its width (halving steps, full height kept) to the
   projected physical width, then let CSS stretch that low-frequency bitmap
   over the 3D face. Texture resolution then matches the on-screen projection,
   so bilinear sampling stays smooth during motion.

## Decision

Option 4. `src/shelfCover.ts` computes the projected strip size
(`depth * sin(turn) * dpr`, capped DPR 3) with 2x oversampling and bakes a tiny
PNG data URL with horizontal-only halving passes; `BookSpine.vue` swaps the
cover image to that strip asynchronously and falls back to the original image
when canvas is unavailable. Two texels per projected physical pixel (instead
of 1:1) keep the cover-art pattern readable — a 1:1 strip removed all shimmer
but averaged the ~10 px edge into an unrecognisable smear — while bilinear
downsampling by ~2x remains smooth during motion. Strips are cached in memory
per cover + box + DPR + angle with one pending promise shared by every view:
the drag ghost mounts with the shelf copy's already-resolved strip
synchronously (same 8° shelf strip, slightly upscaled by the ghost's wider
12° angle), so grabbing never swaps cover artwork or regenerates the
thumbnail. The `.book__pages` face uses smooth page-block shading instead of
repeating 1–2 px stripes, which would alias under the same steep
foreshortening.

## Consequences

- Shelf cover edges and the moving drag ghost render without stairs/shimmer,
  and keep the real cover-art sliver.
- The strip is wider than its projected aspect (2x oversampling), so the
  shelf cover image must use `object-fit: fill` for it; `object-fit: cover`
  crops most of the cover height and stretches the middle slice.
- One tiny strip (~2–10 KB PNG) is generated per book cover and cached in
  memory (up to 80 covers); it is not persisted, and the original cover data
  URL remains the stored source of truth.
- If the CSS shelf turn angle changes, keep `SHELF_TURN_DEG` in sync with
  `--shelf-turn`; the drag ghost reuses the shelf strip at its wider 12° angle.
