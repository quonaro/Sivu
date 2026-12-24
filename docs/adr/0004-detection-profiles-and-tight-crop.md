# 0004. Detection profiles and tight crop quads

## Context

The crop refinement used to return only an axis-aligned rect for both model
paths. A slightly tilted spine therefore got a loose box with background in the
corners, and the saliency path always won over the text-aware path whenever the
saliency model saw anything. On top of that there was no way to trade quality
for speed on slower phones.

## Options considered

1. **Add a heavier model for a "quality" mode.** Better masks, but adds tens of
   megabytes to the app and slows down WASM inference on mid-range phones.
2. **Keep one fixed pipeline.** Simpler, but no control for the user and the
   tilted-spine crop stays loose.
3. **Three profiles over the existing models plus edge-snapped quads.**
   **Chosen.** No new model files, and the geometry fix benefits every profile.

## Decision

- Settings gain `detectModel: 'quality' | 'balanced' | 'speed'`, default
  `balanced`, persisted with the app settings (older rows without the field load
  as `balanced`). The Profile screen exposes it as "Модель определения" with
  "Качество / Баланс / Скорость".
- `balanced` keeps the saliency model first and the text detector as fallback.
- `quality` tries the text-aware path first (higher detector resolution, 1280 px
  longest side) and falls back to saliency.
- `speed` skips the saliency model and runs only the text detector at 480 px,
  with a smaller edge-refine frame.
- Both model paths now produce a quadrilateral:
  - `src/engine/quad.ts` fits a tilted quad to the largest saliency region
    (row/column extent lines intersected) instead of taking its bounding box;
  - `refineQuad()` snaps each side to the strongest colour edge of the scan
    area with a robust line fit, keeping the quad tilted and tight.
- The crop screen animates the four corners onto the detected quad, and keeps
  the `fitsAim()` guard against jumping to another subject.

## Consequences

- Tilted spines get a crop that follows the book rather than a loose rectangle.
- Speed mode avoids loading the 4.6 MB saliency model; quality mode spends more
  time on the text path and edge snapping.
- Covered by `src/engine/quad.test.ts`, `src/store.test.ts`,
  `src/views/ProfileView.test.ts` and `src/views/ScanView.test.ts`.
- The models are still existing ONNX files; replacing or fine-tuning them can
  be done behind the same profile interface later.
