# 0003. Manual shutter and crop refinement anchored to the aimed outline

## Context

The scan preview ran the heuristic detector every 250 ms, highlighted the
detected outline, and took the photo by itself after five steady hits
(`nextSteadyHits`, `AUTO_CAPTURE_HITS`). In use this fired when the user was
still aiming, and the photo moved to the crop screen unexpectedly.

The crop also drifted away from the highlighted frame. `capture()` cleared the
live detection through `stopCamera()` before building the scan area for the
ONNX models, so `refineCrop` always scanned the whole photo; the saliency
model then picked the most salient subject (a face next to the spine) and
animated the crop there. `retryDetect()` and gallery import also scanned the
full photo with no anchor.

## Options considered

1. **Tune the auto-capture thresholds.** Still surprising: the camera would
   keep deciding when to shoot, and a false detection still opens the crop.
2. **Remove auto-capture; keep refinement unconstrained.** Fixes the surprise
   shutter, but the saliency model can still jump to any subject.
3. **Manual shutter only, touch to capture.** No hidden timer; the realtime
   outline stays a live hint. **Chosen**, together with an anchored refine.

## Decision

- The live preview still highlights the detected spine outline, but only the
  shutter button takes the photo. `nextSteadyHits` and the steady-hits
  auto-capture state are removed.
- `capture()` reads the aimed rect before `stopCamera()` clears it and passes
  it to `refineCrop`; the ONNX models scan the aim grown by
  `REFINE_MARGIN = 0.15`.
- `retryDetect()` and gallery import also pass the current crop bounds
  (`quadBounds(corners)`), so a retry refines around the selection instead of
  re-deciding the whole photo.
- `fitsAim()` rejects any model result that leaves the aim's margin or barely
  overlaps the aim, keeping the crop on the outline the user saw.

## Consequences

- Taking a photo is always an explicit tap or click.
- Refinement can still tighten the crop inside the aimed area, but cannot
  jump to a face or another object outside it.
- Covered by `src/views/ScanView.test.ts`, `src/detection.test.ts`
  (`fitsAim`) and `src/warp.test.ts` (`quadBounds`).
