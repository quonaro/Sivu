# 0047. Keep the scanner responsive while its models warm up on Android

## Context

Opening the scanner on the Android phone felt slow: the dark camera screen
stayed on the spinner for several seconds, especially after an app start.

Three things stacked up on that path:

- `ScanView` mounted and immediately called `preloadDetector('sivu')`. That
  creates the 22 MB `sivu-rtmdet.onnx` session and runs a 640×640 warm-up. On
  Android WebGPU is disabled (ADR 0031), and ORT's WASM backend ran the
  session build and inference on the main thread, freezing the view transition,
  the camera preview and the spinner.
- `preloadRestore()` ran at the same moment, spinning up the restore worker
  which compiles the same ~29 MB ORT WASM binary and loads its model.
- `waitForLiveFrames` kept the preview hidden and the shutter disabled until
  two 32×32 sampled frames differed by more than 1 level, with a 2 s timeout.
  On a still scene the downscaled frames differ by almost nothing, so the
  screen waited the full timeout even when the camera was already live.

## Options considered

1. **Leave the preloads and only cut the camera timeout.** Helps a little, but
   the main-thread session build still freezes the scanner on cold start.
2. **Move every detector (and later OCR) into our own dedicated worker
   wrapper.** Clean threading model, but a larger refactor: `ocr.ts` functions
   accept `CanvasImageSource` and are consumed synchronously by crop and lookup
   paths; all of them would need message plumbing and mirrored tests.
3. **Use ORT's built-in WASM proxy worker on Android, show the preview before
   the live-frame check, and warm models after the preview is up.** **Chosen.**
   Smallest change; keeps desktop WebGPU untouched.

## Decision

- `ocr.ts` sets `ort.env.wasm.proxy = !allowWebGpu(navigator.userAgent)`
  before creating any session. On Android all WASM session creation, warm-up
  and inference now run in ORT's proxy worker; desktop keeps the direct path.
- `vite.config.ts` splits `onnxruntime*` into its own `ort` chunk
  (`manualChunks`). ORT's proxy worker is spawned from the module's own
  `import.meta.url`; without the split it would load the app bundle as a
  worker and boot Vue in an environment without a document.
- `ScanView` sets `videoReady` right after the stream plays so the preview and
  camera UI appear immediately. A separate `cameraLive` flag is set once
  `waitForLiveFrames` sees live frames; detection and the shutter wait for it.
- `waitForLiveFrames` defaults shorten to an 80 ms sample interval and an
  800 ms timeout, so a still scene no longer keeps the shutter locked for 2 s.
- The detector starts warming as soon as the preview (or camera error) is up;
  the restore model waits until the live frames arrive, since it is only
  needed after the shutter and crop.

## Consequences

- Tapping scan paints the camera screen immediately; the 22 MB model session
  build no longer blocks the UI thread on Android. The first shutter still has
  to wait for the model warm-up to finish, as before.
- The built app now has a standalone `ort-*.js` chunk that works both as an
  imported module and as ORT's proxy worker script.
- Covered by `src/ocr.test.ts` (proxy flag on Android, direct on desktop),
  `src/camera.test.ts` (short default live-frame wait) and
  `src/views/ScanView.test.ts` (preview visible before live frames, shutter
  gated until they arrive, restore preload deferred).
