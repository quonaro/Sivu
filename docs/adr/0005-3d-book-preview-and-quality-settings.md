# 0005. 3D book preview on scan confirm and quality settings

## Context

After a spine scan the confirm screen showed only a flat 2D copy of the cropped
photo. The reference flow (4–8 s) immediately shows a 3D
book on the confirm screen: the scanned spine is mapped onto the book side, the
front and back covers are tap targets for taking photos, and the model can be
rotated, panned and zoomed. The app also needs the same graphics/cover quality
knobs that Vihko already exposes, so low-end phones can trade smoothness for
battery.

## Options considered

1. **CSS 3D transforms.** No dependency, but a book with six faces, lighting,
   shadows, cover raycasting and inertia gets fragile and cannot match Vihko's
   renderer quality tiers.
2. **Always-on WebGL on the confirm screen.** Heavy for a form that is mostly
   2D, and pulls three.js into the main bundle.
3. **Lazy-loaded three.js viewer with a 2D fallback, quality tiers shared with
   Vihko.** **Chosen.** Keeps the main bundle light, reuses Vihko's stage and
   gesture math, and still works when WebGL is unavailable.

## Decision

- The confirm screen becomes a dark 3D stage with a cream bottom sheet:
  `Book3D.vue` lazily imports `src/three/bookScene.ts` and mounts the
  single-book scene; if WebGL or the import fails, it shows a static 2D book
  with the same photo buttons.
- The scene builds covered hardcover geometry from the cropped spine photo plus
  optional front (`cover`) and back (`coverBack`) cover photos, with a paper
  block and soft shadow. Missing covers are painted placeholders using the
  deterministic spine palette and title/author.
- Interaction: one-finger drag orbits with inertia, two-finger pinch zooms and
  the pinch midpoint pans, wheel zooms, shift/right-drag pans, and a tap
  raycasts the front/back cover boards to request a cover photo. A reset button
  restores the initial pose. Pure math lives in `src/three/bookMath.ts`.
- Cover photos are taken through a hidden `image/*` input with
  `capture="environment"`, downscaled with `readImageFile` (longest side
  1280 px) and stored as data URLs. Books gain `coverBack?: string`; older rows
  remain valid because rows are JSON objects.
- Settings gain `renderQuality` and `coverQuality` (`low | medium | high |
  ultra`, default `medium`), persisted in the app settings row and exposed on
  the Profile screen as "Качество графики" and "Качество обложек". Render tiers
  mirror Vihko: pixel-ratio cap, canvas MSAA at medium, HDR composer + FXAA at
  high/ultra, shadow-map size and VSM blur parameters. Cover quality sets the
  generated cover/spine canvas height (512 / 768 / 1024 / 1536 px).
- The 3D viewer uses a render-on-demand `FramePump` and disposes geometries,
  materials, textures, the composer and the renderer on unmount or quality
  change.

## Consequences

- The confirm flow now matches the reference video and stores front/back cover
  photos alongside the spine photo.
- three.js and the post-processing chunks load only when the confirm screen
  opens; jsdom tests stub `Book3D` or mock `BookScene`, while pure math, texture
  sizing, profile settings and persistence are unit tested.
- Render and cover quality can be changed from Profile; the next preview uses
  the new tiers, and an open preview rebuilds when its props change.
- Future views (book sheet, 3D shelf) can reuse `src/three/stage.ts` and the
  same quality tiers.
