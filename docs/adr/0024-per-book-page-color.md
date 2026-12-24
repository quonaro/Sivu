# 0024. Per-book page color

## Context

After per-book cover materials (ADR 0022), books still shared one fixed cream
paper block on the shelf, thumbnails and in the 3D preview. Users want to make
a specific copy recognizable by tinting its page edges — either with a natural
paper shade (white, cream, aged, gray, painted black) or any custom color.

## Options considered

1. **Global setting.** Simple, but loses the per-book identity and does not
   match cover material being stored on the book row.
2. **Store generated page textures.** Duplicates art and breaks when sizes or
   palette values change.
3. **Store a preset id or `#rrggbb` on the book and derive tones at render
   time. Chosen.** The field stays tiny and export/import-compatible; CSS
   gradients and canvas textures are derived from one normalized value.

## Decision

- `PageColorPreset` (`white | cream | aged | gray | black`) and `PageColor`
  (a preset or a `#rrggbb` string) live in `src/types.ts`. `Book` and
  `BookInput` gain `pageColor?: PageColor`; older rows omit it and resolve to
  cream.
- `src/pageColor.ts` owns `PAGE_TONES`, hex normalization
  (`normalizeCustomPageColor`), fallback resolution (`resolvePageColor`),
  derived custom tones (`pageTone`), CSS variables (`pageCssVars`) and the
  ruled canvas painter (`paintPageBlock`). Custom colors derive light, dark,
  edge, line, face and board tones from the single base RGB value; dark tints
  get light sheet lines, light tints get dark ones.
- `store.setPageColor(id, color)` persists the normalized value through
  `updateBook`, so it survives reload/export/import.
- `BookPageColorPicker.vue` shows the presets plus a custom option backed by a
  native `<input type="color">` that saves immediately. It is opened from the
  book sheet "Цвет страниц" field and the context-menu action; both show the
  current preset name or "Свой цвет".
- Rendering: `BookSpine` (main shelf page block) and `BookFace` (search/result
  thumbnails) set `--page-*` CSS variables consumed by `style.css`;
  `Book3D`/`BookScene` repaint the WebGL page-block canvas and cardboard board
  edge when the color changes. Cream reproduces the previous look exactly.
- Tests cover validation/custom normalization, palette derivation, canvas
  painting, store persistence, DOM variables, the picker (including custom
  color), and both entry points.
