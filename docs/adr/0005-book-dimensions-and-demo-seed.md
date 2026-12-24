# 0005. Physical book dimensions and dev demo seed

## Context

The shelf and 3D preview used fixed proportions (`BOOK_W/H/D` and derived
spine sizes from page count), so every book looked the same shape. For
development on `lota dev` the library also starts empty, which makes it hard
to judge shelf layout and the 3D book viewer with realistic variety.

## Options considered

1. **Derive all geometry from page count.** No new fields, but page count says
   nothing about trim size or cover aspect ratio.
2. **Store normalized ratios only.** Enough for the mesh, but loses the real
   millimetre dimensions the user sees on a physical book.
3. **Optional physical size in millimetres + dev-only demo seed.** **Chosen.**
   Keeps old rows valid, lets the shelf and 3D mesh use real dimensions, and
   gives `lota dev` a rich sample library without touching production builds.

## Decision

- `Book` / `BookInput` gain optional `size: { width, height, thickness }` in
  millimetres. `src/bookSize.ts` clamps and validates it; missing sizes fall
  back to a 132 × 200 × 36 mm trade paperback, preserving the old 3D
  `0.66 / 1 / 0.18` proportions.
- Shelf spines use `spineWidth(pages, size)` / `spineHeight(pages, size)` and
  fall back to the page-count heuristic when no size is stored. Only a real
  spine photo (`book.spine`) fills the spine; a front cover alone keeps the
  generated title spine.
- `bookScene` / `bookTexture` take the size from `BookArt.size`: texture
  aspects come from the physical proportions and the mesh is rebuilt when the
  size changes. The 3D height is scaled against a 200 mm reference and clamped
  to 0.65–1.25 so both pocket books and atlases fit the camera.
- The book sheet exposes width × height × thickness inputs and a tappable
  preview that opens the 3D viewer for the saved book (photos can be added
  from there too).
- `src/demo.ts` holds 40 books across four shelves with 40 distinct physical
  formats, mixed statuses/progress/ratings/quotes/sessions, and covers
  downloaded from Open Library into `public/demo/covers/`.
- `initStore` seeds the demo only when the library is empty and
  `import.meta.env.DEV && VITE_DEMO_SEED === '1'`. The `lota dev emu/mob`
  tasks start Vite with that variable; `pnpm dev:demo` does the same locally.
  Production builds and tests never seed automatically.

## Consequences

- Old persisted books load unchanged and render with default proportions.
- Demo covers add ~1 MB to `public/demo/covers/`; they are static dev assets,
  so the production bundle carries them too unless split out later.
- Covered by `src/bookSize.test.ts`, `src/demo.test.ts`, `src/shelf.test.ts`,
  `src/three/bookTexture.test.ts`, `src/components/BookSpine.test.ts`,
  `src/components/Book3D.test.ts` and `src/store.test.ts`.
