# 0022. Per-book cover material

## Context

Books in Sivu have generated covers and spines unless the user photographed
them. Vihko lets each journal pick its own cover texture: paper grain, smooth
or comic halftone. Sivu kept only the deterministic palette, so every generated
cover looked like the same flat printed surface.

The material belongs to one concrete book, not to the whole app, and the user
asked to pick it from the book sheet as well as from the book context menu
(the screenshot's action list).

## Options considered

1. **Global setting for all books.** Simple, but it loses the per-book identity
   the user asked for and does not match Vihko.
2. **Persist a generated texture image.** Duplicates the art into every book
   row and breaks when the palette/size changes.
3. **Store an enum and paint it at render time. Copied from Vihko. Chosen.**
   `coverTexture?: 'paper' | 'smooth' | 'comic'` stays a tiny field; DOM faces
   get CSS overlay classes, the WebGL preview paints the same material into
   the generated face canvases, and material also tunes surface roughness.

## Decision

- `CoverTexture` / `COVER_TEXTURES` live in `src/types.ts`; `Book` and
  `BookInput` gain `coverTexture?: CoverTexture`. Older rows omit it and
  `resolveCoverTexture` (`src/material.ts`) defaults to `paper` and normalizes
  unknown values to `paper`.
- `store.setCoverTexture(id, texture)` writes the field through `updateBook`,
  so it persists in SQLite/IndexedDB/localStorage and survives export/import.
- `BookMaterialPicker.vue` adapts Vihko's `CoverTexturePicker` to Sivu's shared
  `Modal`: three options with Vihko's copy, swatches, descriptions and check.
  Picking saves immediately and closes.
- Entry points: the book sheet has a "Материал книги" field showing the current
  material; the context menu has a matching action that also shows the current
  material and opens the same picker above the menu.
- Overlay on every face: `BookSpine`, `BookFace`, `Book3D` (UV, fallback and
  WebGL) always apply `material-paper` / `material-smooth` / `material-comic`
  and paint `paintCoverMaterial` as a semi-transparent layer on top of both
  generated art and photo covers/spines (texture pseudo-elements sit above
  images and shading; WebGL paints grain/halftone after the photo/placeholder
  and its text). This follows the user's clarification that the material is a
  translucent texture overlaid on the book, not only generated-art styling.
- The WebGL `BookScene` maps the material to roughness and environment
  intensity (`smooth` is glossy with a strong sheen, `paper` matte, `comic` the
  most matte). Canvas grain/halftone are scaled from the baked face height to
  match the CSS swatch density at 280 px, so comic dots and paper lines stay
  visible in the 3D preview instead of being filtered into a flat surface; the
  UV/DOM smooth material gets a translucent gloss pass as well.

## Consequences

- The material is pure derived rendering; changing it never rewrites photos or
  generated art, only the book row's enum and the pre-baked 3D textures.
- Because the overlay is translucent, a photo cover remains readable while its
  surface finish (grain or comic dots) still shows across the whole book.
- Tests cover normalization, canvas painting, store persistence/reload,
  DOM classes in `BookSpine`/`BookFace`/`Book3D`, roughness tiers, the picker
  and both entry points (sheet and context menu).
