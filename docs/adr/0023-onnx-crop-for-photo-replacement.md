# 0023. ONNX crop editor for cover and spine photo replacement

## Context

Replacing a book's front/back cover or spine from the book sheet opened the file
picker and stored the picked image as-is (`readImageFile`). Unlike the scan
flow, the photo was never tightened to the book outline, perspective was not
straightened and the user could not adjust the bounds. Cover photos taken on a
table therefore carried background, fingers or glare into the 3D book texture,
and the spine replacement could not benefit from the detector used while
scanning.

## Options considered

1. **Keep the direct image replacement.** Simplest, but cover/spine photos stay
   un-cropped and inconsistent with the scan result.
2. **Reuse only the saliency/text detector and auto-crop without handles.**
   Improves framing, but a wrong detection (a hand, another object or a
   decorative cover) leaves the user no way to fix the bounds.
3. **Share the scan crop editor: ONNX refinement plus four draggable corners.**
   **Chosen.** The picked photo goes through the same detector path and manual
   quad handles as scanning, then the confirmed result is warped, normalized
   and stored.

## Decision

- `src/usePhotoCrop.ts` extracts the scan crop state and behaviour: corners in
  shares of the photo, animated ONNX refinement (`detectForCrop` with the
  selected `detectModel`), manual pointer dragging where a user drag always
  wins over a late detection, perspective warp, glare/contrast normalization
  and `cropPhoto()`.
- `ScanView` uses the composable for its capture/gallery crop without changing
  its aim-anchored behaviour; `ScanConfirmPanel`'s spine re-shoot already uses
  that flow, and front/back cover picks now open the same editor.
- `PhotoCropDialog.vue` wraps `ScanCropStage` in a full-screen
  `Modal` (`crop-modal` overrides the modal card styling) for book-sheet photo
  replacement. Picked front/back covers and the spine start from
  `FULL_PHOTO_QUAD` (nearly the whole photo) and are refined over the whole
  image by `detectForPhoto`, which runs saliency first (balanced edge-snapping
  resolution) for every profile and uses text detection only as a checked
  fallback. This avoids the quality profile's text-first scan order cropping a
  cover down to a narrow printed title strip or a stitched text cluster, and
  rejects tiny region results below 1% of the frame. The result is saved only
  after confirmation; closing keeps the old photo.
- `detectForCrop` keeps the selected-profile ordering for scanning, where the
  live aim already frames the spine.
- `BookSheet` updates only the targeted face (`cover`, `coverBack` or `spine`)
  after the crop is confirmed; the photo is read with `readFileAsDataURL` so the
  detector and warp receive the full-resolution source, capped by the existing
  crop limits.

## Consequences

- Cover and spine replacement match the scan flow: ONNX auto-bounds, manual
  four-corner adjustment, straightening and photo normalization.
- Model selection in Profile applies to photo replacement as well.
- Cancel/Escape/backdrop closes the crop and leaves the existing book row
  untouched.
- Covered by `src/components/BookSheet.test.ts` (ONNX call, detected corners,
  front/back/spine updates, cancel, manual drag winning over a late detection)
  and `src/views/ScanView.test.ts` (cover pick through the crop dialog).
