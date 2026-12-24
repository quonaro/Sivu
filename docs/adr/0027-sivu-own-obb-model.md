# 0027. Own Sivu OBB model for cover and spine detection

> Superseded by ADR 0032: the shipped detector is now RTMDet-R-tiny
> (Apache-2.0, `public/models/sivu-rtmdet.onnx`) to remove the AGPL-3.0
> Ultralytics dependency described below. This document is kept for history.

## Context

The three detection profiles (`quality`, `balanced`, `speed`) only choose
between the U2Netp saliency model and the PP-OCR text detector. Both were
trained for other domains: saliency segments any salient subject (a hand or a
title block can win) and text detection only sees printed glyphs. Covers with
little text, plain spines and books held in a hand therefore still produce
loose or clipped crops. The TODO already proposed training a small model on
our own photos.

## Options considered

1. **Replace saliency with a stronger general model (EdgeSAM, MobileSAM,
   BiRefNet).** Better masks, but still zero-shot: a hand holding a cover is
   as salient as the cover, and the mobile variants push memory and WASM
   latency up.
2. **Corner/quad models such as DocQuadNet.** Trained on documents, not on
   book covers/spines held in a hand; unclear tensor budget on mobile.
3. **Fine-tune a small oriented object detector (YOLO11n-OBB) on our own
   book photos and keep the existing pipelines as fallback.** **Chosen.** It
   directly predicts one oriented box for a cover or spine, runs through the
   same ORT-Web WASM stack, and can be swapped behind a fourth profile without
   touching the scan/crop UI.

## Decision

- `DetectModel` gains `'sivu'`; settings default stays `balanced`, and the
  Profile "Модель определения" control now offers **Качество / Баланс /
  Скорость / Sivu**. `sivu` runs our model first and falls back to balanced
  saliency then text detection if the model is missing or finds nothing.
- The model is `YOLO11n-OBB` (one class `book`) at 640×640 letterboxed input,
  exported to `public/models/sivu-obb.onnx` (fp32, opset 17, simplified,
  10.8 MB). Decoding (`[cx, cy, w, h, conf, angle]` per anchor → clockwise
  quad, polygon IoU greedy NMS, with a score penalty for boxes leaving the
  photo edge) is pure TS in `src/engine/obb.ts` with unit tests; the result is
  lightly snapped with `refineQuad(..., 0.4)` so perspective covers become
  tight quads instead of pure rotated rectangles.
- Training pipeline lives in `training/` (not bundled):
  - `make_dataset.py` composites the demo covers and procedural spines onto
    varied room/shelf/hand backgrounds with perspective, lighting, cast
    shadow bands, darks and camera degradations (~2.4k images) and mixes in
    annotated real photos (repeated twice in train);
  - `fetch_wikimedia.py` / `fetch_photos.py` collect freely licensed real
    photos; `seed_labels.py` drafts oriented labels with a COCO YOLO11s book
    detector + MobileSAM masks; `label.html` + `import_labels.py` allow manual
    corner labeling; `prepare_real.py` + `real_exclude.txt` copy the reviewed
    photos into `training/real/`;
  - `train.py` fine-tunes on CUDA (RTX 4060, 2.6M params, 10.8 MB ONNX) and
    exports the model.
- Measured on the held-out real/synthetic val split (279 images, 379 boxes):
  mAP50 0.958, mAP50-95 0.898. On the desktop RTX 4060 + Chrome WebGPU warm
  detection is ~25–33 ms (was ~570 ms on single-thread WASM); Android timing
  is still to measure.
- Saliency path improvements shipped together: U2Netp output is no longer
  min-max stretched (raw sigmoid probabilities), `maskQuad` chooses components
  by saliency mass rather than pixel count, `refineQuad` samples almost the
  whole side and accepts a `spread` factor for precise models.
- Licences: dataset photos are CC0 / public domain / CC BY / CC BY-SA, used
  locally and gitignored; Ultralytics YOLO11 weights and code are AGPL-3.0
  and noted in `training/README.md`.

## Consequences

- Covers and spines in hands/rooms get a tighter, tilted quad from the Sivu
  profile; manual corner drag and the aim guard still win.
- Adds `public/models/sivu-obb.onnx` to the web/APK bundle and one lazy ORT
  session; all other profiles are unchanged in size.
- `sivu` still works offline and degrades to the existing balanced pipeline
  if the model file fails to load.
- Covered by `src/engine/obb.test.ts`, `src/engine/quad.test.ts`,
  `src/scanCropDetect.test.ts`, `src/store.test.ts`,
  `src/views/ProfileView.test.ts`.
- If the model is retrained: replace `public/models/sivu-obb.onnx` with the
  same input shape and output layout; update the threshold in
  `detectSivuBook` only if the calibrated confidences change.
