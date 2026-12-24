# 0028. WebGPU inference for static-shape micro models

## Context

All four models ran on `onnxruntime-web` WASM with `numThreads = 1`. On the
development desktop (RTX 4060, Chrome 158) a warm `sivu-obb.onnx` call took
~0.57 s and U2Netp saliency ~3.0 s, even though the networks themselves are
tiny (2.65M and 0.43M parameters). The time went into single-threaded WASM
compute and fixed per-call overhead, not into model size. The WebGPU adapter
is available in Chrome/WebView; the PP-OCR det/rec models have dynamic
width/height, while `sivu-obb.onnx` and `u2netp.onnx` have static inputs.

## Options considered

1. **Keep WASM only, add 4 threads.** Needs `SharedArrayBuffer` and
   cross-origin isolation; the Capacitor/static hosting path does not set
   COOP/COEP headers, so most hosts still run one thread.
2. **Native ncnn/MNN/OpenVINO plugin.** Best ceiling on Android/Intel Arc, but
   a new Capacitor plugin, separate model exports and build tooling.
3. **WebGPU execution provider in `onnxruntime-web` with WASM fallback for
   static-shape models, plus capability-based threads and prewarming.**
   **Chosen** — same ONNX files, no native code, immediate win on every
   WebGPU-capable browser/WebView.

## Decision

- Import `onnxruntime-web/webgpu` (JSEP/asyncify bundle) instead of
  `onnxruntime-web/wasm`.
- `createSession(url, useWebGpu)` probes `navigator.gpu.requestAdapter()` once
  and creates static-shape sessions (our Sivu OBB model, U2Netp saliency) with
  `executionProviders: ['webgpu', 'wasm']` (per-node CPU fallback) and falls
  back to whole-session WASM on any creation error.
- Dynamic-shape PP-OCR det/rec remain on WASM: WebGPU recompiles shaders for
  every new line/width and stalled `recognizeSpine` for >30 s in a test.
- `ort.env.wasm.numThreads` is 1 when `SharedArrayBuffer` is missing (iOS) and
  up to 4 on hosts that expose it.
- `preloadDetector(model)` warms the selected model (Sivu, or saliency for
  balanced/quality) when the scan view mounts, hiding the ~0.5 s WebGPU
  session/shader compilation behind the camera preview. A zero-tensor warmup
  runs once; failures are ignored and retried on real use.

## Consequences

- On the RTX 4060 desktop in Chrome: warm Sivu detection **~25–33 ms** vs
  ~570 ms WASM (**~20×**); warm U2Netp saliency **~62 ms** vs ~3 s WASM.
  `preloadDetector` takes ~0.5 s hidden behind camera preview; without
  WebGPU the first Sivu call is ~1.4 s and subsequent ones ~0.6 s.
- Bundled ORT wasm becomes the JSEP/asyncify build: 28.7 MB raw (~7.2 MB
  gzip) instead of 14.8 MB (~3.8 MB gzip), so the app payload grows ~3.4 MB
  gzip. Runtime models are unchanged.
- Dynamic OCR and all WebViews without WebGPU keep working on the same wasm
  bundle; Android WebView timing is still to measure.
- Covered by existing detection tests and a scan-view preload assertion
  (`src/views/ScanView.test.ts`); OBB decoding/geometry is unchanged.
- Next step if mobile GPU/WebGPU is unavailable: native ncnn/MNN/ExecuTorch
  plugin (Android Vulkan), or OpenVINO on Intel Arc for desktop/dev.
