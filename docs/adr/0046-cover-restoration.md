# 0046. Cover restoration: conservative classic pass plus a tiny NAFNet ONNX model

## Context

Scanned front/back covers are stored as the book's cover texture, and photos
taken in normal room light often look washed out: uneven light, colour cast,
faded print, blur/noise and white specular blobs (the faded circle on the
"Eugene Onegin" cover). The existing `enhanceImage()` pass (`src/engine/enhance.ts`,
mirrored in `engine/enhance.go`) tried to estimate a global white-glare
baseline from minimum-channel medians and subtract it per cell. On real
multi-colour covers that is destructive: on a synthetic degraded cover it
dropped PSNR from 18.8 dB to 7.07 dB and turned the artwork into neon noise;
its unit test only covered an orange spine with a white blob. A simple
global-gradient flattening prototype was also harmful (PSNR 17.47 dB) because
large design areas (dark artwork, saturated bands) are indistinguishable from
lighting in a single photo. Official digital covers (Open Library / Google
Books / Internet Archive by ISBN) are clean but many books are not available
that way, so the restoration has to work from the user's photo.

## Options considered

1. **Official cover lookup only.** Truly clean when available, but coverage
   gaps and edition mismatches; already partly present for metadata lookup.
2. **Deterministic restoration (B) only.** Flat-field/lighting correction,
   glare subtraction, local contrast, saturation and sharpening. Cheap and
   offline, but large specular/faded regions cannot be distinguished reliably
   from design content; aggressive variants destroy covers.
3. **Generative/vector redraw (SVG-like).** A micro-model cannot recover
   overexposed detail; redrawing text/shapes hallucinates content and needs
   server-class models. Rejected.
4. **Safe classic pass (B) + tiny learned restoration model (C).** **Chosen.**
   B keeps the photo recognisable and is the always-available fallback; C is a
   small fully-convolutional residual network trained on synthetic
   degradations of clean covers, run once per cover scan on-device.

## Decision

- **B — conservative `enhanceImage`**: luminance contrast expansion around the
  midtone (capped at 1.25×, never compressing), modest +10% saturation around
  luma, and a clamped (±10 levels) luminance unsharp mask. No global glare
  baseline, no per-cell chroma borrowing, no local lighting flattening. Integer
  arithmetic in TS and Go with a shared parity fixture.
- **C — `sivu-cover-restore.onnx`**: a width-12 NAFNet variant (1 block per
  encoder/decoder level, 2 middle blocks, ~1.03M parameters, ~4.25 MB fp32),
  static input `1×3×96×64` (a 2:3 cover downscaled to 64×96), RGB in `[0,1]`,
  residual output (`out = input + correction`). Architecture follows
  MIT-licensed NAFNet (megvii-research/NAFNet); down/up-sampling uses Conv2d /
  nearest+Conv2d so the ONNX graph stays WebGPU/WASM friendly. Working at low
  resolution lets the model focus on smooth restoration (glare, faded print,
  lighting, colour cast) while full-resolution text stays sharp: the app takes
  `output − input` as a smooth RGB residual, upsamples it bilinearly and adds
  it to the classic-normalised full-resolution crop. Training:
  `training/restore_lowres.py` builds 64×96 pairs from the synthetic dataset
  (degraded side passed through the B pass); `training/train_restore.py` trains
  with L1 + 0.2 SSIM, AdamW, warmup + cosine (12k steps, batch 8; runs on CUDA
  or CPU); export via `training/export_restore_onnx.py` with PyTorch↔ONNX
  parity check.
- **Runtime**: `src/restore.ts` draws the cropped cover (longest side capped at
  1280 px) and a 64×96 downscale, packs NCHW float32, sends the downscale to
  `src/restoreWorker.ts` (a dedicated module worker running
  `onnxruntime-web/webgpu`, WebGPU→WASM fallback, its own WASM stack so it
  never interleaves with OCR on the main thread), then applies the upsampled
  residual to the full-resolution pixels. Any failure or a 20 s timeout
  returns `null`; the classic-normalised photo is kept. Results are stored as
  JPEG data URLs in the existing `cover` / `coverBack` fields; the original
  photo is not retained (user decision).
- **Flow**: in `ScanView.finishCrop`, front/back cover captures run
  `enhanceCover()` (with a "restoring the cover…" overlay); spines keep only
  B; OCR/autoLookup receives the pre-restoration crop canvas. The model is
  warmed on scan screen mount via `preloadRestore()`.

## Consequences

- After the GPU returned, the model was re-trained on an expanded split (6200
  synthetic pairs, width-12 NAFNet, 30k steps, CUDA): on 64 low-res validation
  pairs PSNR 19.86 → 21.09 dB (SSIM 0.909); on 24 full-resolution validation
  pairs PSNR 18.07 dB degraded → 17.82 dB classic B → 21.65 dB restored
  (the previous width-8 model scored 21.23 dB on the same pairs). In the
  Chrome test harness a warm `restoreCover` call takes ~50–150 ms (first
  session load under a second).
- Scanned covers get visible glare/fade/light cleanup without breaking
  design colours; spines and unsupported devices still get the safe B pass.
- Slightly larger web bundle (~4.2 MB model, lazy-loaded only when the scanner
  mounts) and ~1–2 s (CPU WASM phone) / ~100–300 ms (WebGPU) per cover.
- Overexposed pixels are re-synthesised plausibly by the model, not recovered
  literally; very unusual covers may differ from the print original.
- The training dataset (Open Library covers) stays local and gitignored; only
  weights and MIT architecture code are shipped, notices in
  `THIRD_PARTY_NOTICES.md` and `public/licenses/MIT-NAFNet.txt`.
