# 0031. Keep Android inference on WASM (disable WebGPU)

## Context

ADR 0028 enabled `onnxruntime-web`'s WebGPU execution provider for the two
static-shape models (`sivu-obb.onnx`, `u2netp.onnx`) and noted that Android
WebView timing and correctness were still to be measured.

On the phone (Android 13, Chrome 159 WebView, Adreno 6xx, `NTH-NX9`) the
WebGPU adapter is present and sessions are created successfully, but the
outputs are corrupted:

- `sivu-obb.onnx` returns `[1, 6, 8400]` where channel 4 (class confidence) is
  exactly `0.000..0.000` for every anchor, so `decodeObb` finds 0 detections.
  Cold session creation takes ~3.9 s and the run ~2.5 s; warm HTTP-cached
  creation still takes ~0.6 s and the run ~0.4–0.7 s.
- `u2netp.onnx` produces a near-constant mask (many identical interior values)
  and either returns `null` or snaps the crop to a wrong region.
- `detectForPhoto` catches the empty results and falls through Sivu, saliency
  and text detection: the spinner runs ~5–11 s and the crop corners stay at
  `FULL_PHOTO_QUAD`.

The same input on WASM on the same phone detects the cover correctly
(confidence 0.972, tight crop) in ~1.1 s cold (0.43 s session + 0.67 s run)
and ~0.7 s warm. On desktop Chrome with WebGPU the same models remain
correct and much faster (25–61 ms warm).

## Options considered

1. **Validate each WebGPU output and retry on WASM when corrupt.** Generic,
   but still pays the broken WebGPU session/shader/run time (~6–11 s) before
   the fallback, and detecting a corrupt saliency mask is heuristic.
2. **Disable WebGPU on Android and keep WASM there; keep WebGPU on desktop.**
   **Chosen.** Simple, predictable, and matches the measured correctness.
3. **Native GPU inference plugin on Android.** Better ceiling but out of scope
   for fixing the regression.

## Decision

- `src/webgpu.ts` exposes `allowWebGpu(userAgent)`, which returns false when
  the user agent contains `Android`.
- `webGpuAvailable()` in `src/ocr.ts` short-circuits to false on Android
  before requesting an adapter, so `sivu-obb.onnx` and `u2netp.onnx` are
  created on WASM there. Desktop browsers keep the WebGPU path from ADR 0028.

## Consequences

- Android detection is correct again; the default Sivu cover crop completes in
  about 1 second instead of spinning for 5–11 s with no change.
- Android loses the WebGPU acceleration margin (notably saliency on the
  `balanced`/`quality` profiles uses WASM and is slower); Sivu remains the
  default profile.
- Desktop WebGPU acceleration is unchanged.
- Covered by `src/webgpu.test.ts`.
