# 0032. Replace YOLO11n-OBB with RTMDet-R-tiny (Apache-2.0)

## Context

ADR 0027 shipped `public/models/sivu-obb.onnx`, a single-class YOLO11n-OBB
book detector fine-tuned in `training/train.py` with Ultralytics. Ultralytics
code and pretrained weights are AGPL-3.0; distributing the derived ONNX
weights or the app would require AGPL-3.0 compliance (or an Ultralytics
commercial license). The app itself is meant to stay permissively licensed
(MIT) and redistributable without source-release obligations.

The previous WebGPU-on-Android investigation (ADR 0031) also showed that the
old model's confidence channel was the failing part on Adreno WebView, but the
license issue is independent of that runtime bug.

## Options considered

1. **Keep YOLO11n-OBB and release everything under AGPL-3.0.** Legal, but
   forces the whole app + training stack open and complicates distribution.
2. **PP-YOLOE-R-tiny / PaddleDetection (Apache-2.0).** Orinted boxes, no
   copyleft, but heavier than the previous model and a new Paddle stack.
3. **YOLOX-Tiny / PP-PicoDet (Apache-2.0).** Fast axis-aligned detectors, no
   OBB head; loses the direct oriented-quad output and needs extra edge/quad
   heuristics.
4. **RTMDet-R-tiny (OpenMMLab MMRotate, Apache-2.0).** **Chosen.** Similar
   compute class to the old model (4.87M params, ~8 GFLOPs at 640), direct
   rotated boxes, Apache-2.0 toolbox and backbone checkpoint, ONNX export of
   a raw graph with no custom NMS ops (NMS stays in TypeScript).

## Decision

- Train RTMDet-R-tiny on the existing Sivu dataset (synthetic + openly
  licensed real photos) via `training/rtmdet_r_tiny_sivu.py`, converted to
  DOTA annotation layout by `training/convert_to_dota.py`; setup script
  `training/setup_mmrotate.sh` installs MMRotate dev-1.x / MMDetection 3.2 /
  MMCV 2.1 / torch 2.1 cu121.
- Export to `public/models/sivu-rtmdet.onnx` (opset 17, simplified, input
  `1x3x640x640` BGR-normalised, single output `[1, 8400, 6]`:
  `cls_logit, d_left, d_top, d_right, d_bottom, angle_rad`). No NMS or custom
  mmrotate ops in the ONNX graph.
- Preprocessing in `src/ocr.ts`: 640×640 letterbox with grey 114 padding,
  BGR channel order, mean `[103.53, 116.28, 123.675]`, std
  `[57.375, 57.12, 58.395]`.
- Postprocessing in `src/engine/rtmdet.ts`: sigmoid score, distance/angle
  decode, MMRotate le90 angle regularisation, rotated polygon NMS with an
  out-of-bounds penalty, reused `obbQuad`/polygon IoU helpers from
  `src/engine/obb.ts`; tested in `src/engine/rtmdet.test.ts`.
- Remove Ultralytics training scripts, requirements and the old
  `sivu-obb.onnx` from the repository's active tree. Keep the old ADR 0027 as
  historical context only.
- Add project `LICENSE` (MIT), `THIRD_PARTY_NOTICES.md`, and bundled license
  texts under `public/licenses/` (Apache-2.0, MIT, BSD-3-Clause-Go) so the
  APK/web bundle carries the required notices.

## Measured results (RTX 4060, 640x640)

- Final checkpoint: epoch 32 (`training/runs/rtmdet-r-tiny-sivu/epoch_32.pth`,
  4.87M params, 22.2 MB ONNX, opset 17).
- Val split (279 images, 379 boxes) with MMRotate `DOTAMetric` (rotated IoU
  0.5): **AP50 0.904, recall 0.953** (previous YOLO11n-OBB was mAP50 0.958;
  a ~5-point AP drop, recall comparable). Note: DOTA val annotations must be
  loaded after `Resize` so GT stays in original pixel coordinates; an earlier
  pipeline order made all 19 real val images (1280px, scale 0.5) score 0 and
  only affected validation bookkeeping, not training.
- Desktop Chrome 158 WebGPU (RTX 4060), `detectSivuBook` end-to-end including
  colour-edge snap: cold ~0.44 s (session + first run), warm ~46 ms (previous
  YOLO model: warm ~25–33 ms, cold ~0.5 s). Android uses WASM because of the
  WebGPU Adreno bug in ADR 0031.
- ONNX parity: PyTorch wrapper vs exported ONNX max abs diff ~0.0014 on raw
  outputs; TS decoder matches MMRotate predictions on a val sample (centre,
  size, angle, score).
- Exact ONNX output: `[1, 8400, 6]` = `cls_logit, d_left, d_top, d_right,
  d_bottom, angle_rad`; anchors 80x80 (stride 8), 40x40 (16), 20x20 (32);
  decoder in `src/engine/rtmdet.ts`.

## Consequences

- Model weights are Apache-2.0; redistribution only requires keeping notices
  and license text, with no source-release obligation for the app.
- Old `sivu-obb.onnx` remains in git history unless history is rewritten; the
  working tree, build output and app bundle no longer reference or include it.
- Old trained checkpoints in `training/runs/sivu-obb*` and local ultralytics
  installs are gitignored and must not be published with releases.
- Android WebGPU remains disabled (ADR 0031) because the ORT WebGPU bug on
  Adreno WebView affects static models independently of the detector weights;
  RTMDet-R runs on WASM there and on WebGPU on desktop.
- If more accuracy is needed, fine-tune from `epoch_32.pth` with a lower LR for
  another 20–40 epochs; inference latency is independent of the checkpoint.
