# 0001. ONNX book detection in WASM for the scan crop

## Context

The scan flow starts the crop from a heuristic outline detector
(`engine/detect.go`, mirrored in `src/engine/detect.ts`). On real phone photos
it is often off: it can include the finger next to the spine, miss narrow
spines, and stretch to the shutter button. The detector only sees brightness
edges, so a boundary between two equally bright but differently coloured
regions (skin next to an orange spine) is invisible to it.

## Options considered

1. **Keep tuning the heuristic.** Cheap and dependency-free, but a prototype
   with chroma-aware edges, slanted-line support and row-span scoring only
   improved synthetic cases: on the four committed fixtures it scored worse
   than the current detector (avg IoU 0.53 vs 0.66 against hand-checked
   ground truth), and it still failed on real frames with UI overlays.
2. **Native ONNX Runtime via cgo/purego.** Works on desktop and in the
   Capacitor shell, but not in a Go `js/wasm` build (no `dlopen` in the
   browser), and it ties the pipeline to a native library.
3. **A tiny ONNX text detector on ONNX Runtime Web (WASM).** PP-OCRv6 tiny det
   is 1.78 MB (0.43M parameters), runs in the WebView on every phone, and the
   postprocess is plain integer logic that belongs in the Go engine.

## Decision

Use two small ONNX models through `onnxruntime-web` (WASM execution
provider, single thread for iOS):

- **Boundaries: U2Netp saliency (4.6 MB).** It segments the main subject of
  the photo, so it does not need text on the spine at all. Verified on real
  frames: the orange spine and a text-less leather spine both come out as the
  mask, where the text detector saw nothing. The mask's largest connected
  region becomes the crop.
- **Text location: PP-OCRv6 tiny det (1.78 MB, 0.43M parameters).** Kept as
  the fallback (and the future recognition pipeline's detection stage) for
  when the main subject is not the book.

Both run only on the aimed area (the preview outline plus a margin), and all
postprocessing stays in the Go engine:

- `engine/mask.go` finds the largest connected region of the saliency mask;
  `engine/textbox.go` binarizes the text map, finds connected regions, scores
  them and grows each region by the unclip ratio. `src/engine/mask.ts` and
  `src/engine/textbox.ts` mirror them, with parity tests.
- `src/engine/spine.ts` picks the spine-like text region, merges the blobs
  stacked along it and grows the result to the object's edges.
- `src/ocr.ts` loads the models lazily, preprocesses the image and maps boxes
  back to source pixels.
- `ScanView` keeps the heuristic rect as the immediate starting crop, then
  refines it once the photo is available; a user drag wins over a late
  result, and a "finding the edges" status shows while the models run.

The models live in `public/models/`; ORT's wasm binary is bundled by Vite as
an asset.

## Consequences

- The crop now starts on the detected text region, including spines whose
  edge is only a colour change.
- Adds `onnxruntime-web` (~14.8 MB wasm, ~3.8 MB gzipped) to the web bundle
  and one model file to the app; both are cached after the first load.
- Inference is CPU-only and runs once per captured photo, not per preview
  frame, so the live preview stays cheap.
- Boxes are axis-aligned for now; a rotated min-area rect can be added later
  without changing the model.
- The heuristic detector stays as the fallback when the model cannot load.
- In dev the wasm binary is served from `node_modules` (Vite cannot serve the
  `?import` form of a `public/` file); the production build emits it as a
  hashed asset instead.
