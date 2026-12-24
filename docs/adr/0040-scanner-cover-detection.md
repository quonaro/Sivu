# 0040. Scanner recognizes covers as well as spines

## Context

The live scanner and add-book flow were spine-first: the camera frame was a
narrow spine guide (`Совмести корешок с рамкой`), the crop refinement used the
profile-specific `detectForCrop` ordering (text detection first for `quality`,
text-only for `speed`, saliency first for `balanced`, own RTMDet-R-tiny first
for `sivu`), and every crop result was stored as the book's `spine` texture.
Book-sheet photo replacement, meanwhile, used `detectForPhoto` (Sivu OBB or
saliency first, checked text fallback, tiny-region rejection) and let the user
choose front/back/spine. A cover pointed at the scanner therefore could be
cropped to a title strip or treated as a spine, even though the same photo
chosen through the editor was recognized correctly.

## Options considered

1. **Keep the spine path and only add a cover mode to the crop dialog.** Does
   not fix adding a book or re-shooting a cover with the live camera.
2. **Run the ONNX detector on every live preview frame.** Better automatic side
   classification, but heavy on mobile WebView and still cannot distinguish
   front from back cover.
3. **Share the cover-capable photo detector with the scanner and make the
   scanned side explicit.** **Chosen.** The live edge detector reaches wider
   portrait outlines, the guide/hint adapt to the chosen side, and the scan
   crop refines through the same `detectForPhoto` pipeline as editing.

## Decision

- `detectForCrop` is now an alias of `detectForPhoto`: Sivu OBB first in the
  Sivu profile, then saliency (`balanced` scale) for every profile, then the
  profile's text detector, with the 1% minimum area guard. `ScanView` passes
  `detectForPhoto` to `usePhotoCrop` directly.
- Live frame detection (`engine/detect.go` and its JS mirror) widens
  `pairReach` from 28% to 46% so the pure-JS outline detector finds both narrow
  spines and wide front/back cover portraits; fixtures stay unchanged and a
  cover portrait test is shared by both sides.
- The add-book scanner offers icon-labelled `Корешок / Передняя / Задняя`
  chips on the capture preview and in the crop editor. Fixed-side flows (sheet
  photo edit and confirm-screen re-shoot) keep their target side and hide the
  chips. Because gallery photos skip the live preview, the crop editor keeps the
  chips and re-aims/refines the quad for the newly chosen side. The guide frame
  switches between the narrow spine frame and a 132:200 cover portrait, and the
  crop fallback aim uses `COVER_AIM_QUAD` for covers.
- A crop confirmed as front/back cover is stored via `setCoverPhoto` (`cover` /
  `coverBack`) instead of `spine`; front-cover scans also feed title OCR and
  keep the scanned photo even when the automatic lookup returns an online
  cover. Back-cover scans skip title OCR.
- `preloadDetector` warms saliency for every non-Sivu profile because scanner
  refinement now uses it first for all of them.

## Consequences

- Scanning a spine, front cover or back cover behaves like photo replacement:
  ONNX auto-bounds, manual four-corner adjustment, straighten and normalize.
- Adding a book can start from a front or back cover photo; the confirm 3D
  preview still offers tapping the remaining face or spine to scan them next.
- Gallery imports show the same side chips in the crop editor and switching a
  side there updates which face the cropped photo is stored as.
- Covered by `src/engine/detect.test.ts`, `engine/detect_test.go`,
  `src/scanCropDetect.test.ts` and `src/views/ScanView.test.ts`.
