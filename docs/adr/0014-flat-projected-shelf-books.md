# 0014. Pre-projected 2D shelf books, bare shadows and native touch scrolling

## Context

On a smartphone the main library screen dropped frames while scrolling and
dragging: JS frame gaps reached 60–80 ms (baseline over ADB on a 1080×2340
device: average rAF 25 ms, p90 66.7 ms, max 83.3 ms). The shelf is deliberately
DOM/CSS rather than WebGL (ADR 0006), but each book used live CSS 3D
(`perspective` + `preserve-3d` with four transformed faces). Mobile WebView
created **~6 composited layers per book** (288–319 layers on the screen,
~30 CSS megapixels at DPR 2.55), plus a `will-change` layer, two per-book
`drop-shadow` filters rasterizing the whole subtree, a hidden back face, a
280 px-tall plank top face with `drop-shadow`, and a `backdrop-filter` tabbar
blurring the scrolling shelf underneath. Books also used `touch-action: none`
and were scrolled manually on every `pointermove`, while `RefreshView` kept a
non-passive `touchmove` listener on the whole page permanently — both kept
touch scrolling on the main thread.

## Options considered

1. **Virtualize shelves / cull offscreen books.** Reduces work, but the
   visible shelf still creates dozens of compositor layers and filtered
   offscreens from live CSS 3D.
2. **Bake each book to a canvas sprite.** One bitmap per book, but reproducing
   generated spines, scanned photos, text and framed covers in canvas
   duplicates the renderer and is hard to keep in sync.
3. **Pre-project the fixed shelf camera to 2D; keep CSS 3D only for the
   dragged ghost.** The shelf camera never moves (`--shelf-turn: 8deg`,
   `--shelf-pitch: 5deg`, `perspective: 1800px`), so each face's projected
   parallelogram is constant for a given box. Compose the same transforms
   (including perspective and transform origins) into one 2D affine matrix
   per face, paint it with a plain `matrix(...)` transform, replace shadows
   with cached gradients, and leave the single floating drag ghost in real
   CSS 3D. Scroll natively on the compositor; only block `touchmove` once a
   long press has actually lifted a book.

## Decision

Option 3.

- `src/shelfProject.ts` (`shelfProjection`) reproduces the former 3D transform
  stack (`translateZ(-depth/2) rotateY(-8deg) rotateX(-5deg)` around
  `50% 100%` plus the 1800 px perspective) for spine, front cover and top
  pages, outputting a `matrix(a, b, c, d, e, f)` and projected bounds.
  `BookSpine.vue` passes `--book-spine-m`, `--book-cover-m` and
  `--book-pages-m` plus `--book-shadow-left/right`; the CSS faces use
  `transform-origin: 0 0; transform: matrix(var(--book-*-m))` with no
  `perspective`, `preserve-3d`, `backface-visibility` or `will-change`. The
  prefiltered cover strip uses `object-fit: fill` so the whole strip stretches
  over the face instead of being cropped by `cover`.
- `.book::before` supplies the contact + soft cast shadow as two cached
  `radial-gradient`s; the visible back face was removed. The wooden plank is
  pre-projected too: front face as a strip, top face with
  `scaleY(0.08716) skewX(-8deg)`, right end with
  `skewY(-32.14deg) scaleX(0.13917)`, a gradient `::before` shadow and no
  `drop-shadow` filter or 3D context. Its never-visible left face was removed.
- The floating drag ghost still uses `.book--floating`: CSS 3D perspective,
  `preserve-3d`, `will-change` and drop-shadow filters — one element at a time
  instead of every book on the shelf. The drop-settle animation still moves
  that 3D ghost into the slot.
- `.book { touch-action: manipulation }`; touch swipes now scroll vertically on
  the compositor. A long press still lifts the book, and only then does the
  existing non-passive `touchmove` guard prevent the browser from scrolling.
  Moving before the long press cancels the pending lift instead of scrolling
  the page manually in JS.
- `RefreshView` installs its non-passive `touchmove` guard only for a touch
  starting at the top of the page and removes it as soon as the gesture is not
  a pull (or on end/cancel), so normal scrolling is passive.
- The tabbar uses an opaque 96% card tint instead of `backdrop-filter: blur`.

## Consequences

- Desktop compositor layer count for the 40-book demo dropped from **314 to
  17** (shelf layers included); on the phone the 40–83 book library went from
  **288 layers to 8–16**, CSS layer area from 30 MP to ~14–17 MP, and vertical
  touch scroll rAF from avg 25 ms / p90 66.7 ms / max 83.3 ms to
  **avg ~17 ms / p90 16.7 ms**. (Later ADR 0013 limits books per shelf, which
  further reduces the visible book count.)
- The shelf looks the same as the former CSS 3D box at rest and while
  filtering/reordering because the projected matrices match the measured 3D
  faces to ~0.01 px; hover lift is a cheap 2D `translateY` instead of a 3D
  rotation. `src/shelfProject.test.ts` pins the projected bounds.
- Long-press drag still has the full 3D lifted ghost and drop animation.
- Tests cover the projection (`src/shelfProject.test.ts`), removed per-book
  filters/layers and floating-ghost 3D (`BookSpine.test.ts`), native touch
  scroll semantics (`LibraryView.test.ts`) and pull-to-refresh
  (`RefreshView.test.ts`).
