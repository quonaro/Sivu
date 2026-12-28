# 0044. Small OCR recognizer cascade, upscaled small crops and cover orientation

## Context

OCR used only `ppocrv6_tiny_rec_cyrillic.onnx` (2.5 MB), and the text detector
never upscaled small inputs (`scale = Math.min(1, maxSide / max)`), so a narrow
spine with small glyphs reached the detector at the crop's native size. The
Metrika Labs PP-OCRv6 Cyrillic family also ships `small` and `medium` ONNX
recognizers with the same 48 px/CTC interface and the same 850-character
dictionary; `small` is 12.5 MB and fits the app budget, `medium` (62.8 MB) is
too heavy for the APK and WASM inference.

Separately, `recognizeSpine` always rotated tall images a quarter turn to make
spine text horizontal. A portrait front cover is tall too, so cover OCR ran
sideways even though ADR 0040 already wired front-cover scans into the title
lookup.

## Options considered

1. **Replace tiny with small everywhere.** Simplest, but every scan pays the
   larger model's latency even when the tiny read is already confident, and the
   APK always carries the extra 12.5 MB.
2. **Ship medium as an optional download.** Better accuracy ceiling but 63 MB,
   slow on mobile WASM, and adds download/cache UI.
3. **Keep tiny as the fast default and cascade to small when the fast read is
   missing or below 0.8 confidence; make quality selectable in code
   (`fast` / `auto` / `quality`), upscale small crops and split spine/cover
   orientation.** **Chosen.** Best accuracy/latency trade-off without new UI or
   network dependency.

## Decision

- `src/ocr.ts`: `REC_MODEL_URLS` holds `tiny` and `small`; recognizer sessions
  are cached per kind and share the existing dictionary JSON. `recognizeSpine`
  keeps the default `auto` cascade: tiny first, small only if the read is
  null or `confidence < 0.8` (or `quality: 'quality'` forces small first,
  falling back to tiny); `pickBetterRead` keeps the better transcript.
  `fast` skips small. `analyze` now scales small crops up (capped at 4x) so
  tiny glyphs reach the detector at a usable size.
- `src/ocr.ts`: `frameCanvas` only rotates tall images when `rotateTall` is
  true. `recognizeSpine` uses it; new `recognizeCover` passes `rotateTall:
  false` so portrait covers stay upright. `useScanLookup.autoLookup` accepts
  `{ side: 'cover' }` and calls `recognizeCover`; `ScanView` passes it for
  front-cover scans (back covers still skip OCR).
- `public/models/ppocrv6_small_rec_cyrillic.onnx` is bundled (12.5 MB,
  Apache-2.0, Metrika Labs PP-OCRv6 small Cyrillic, same dictionary);
  `THIRD_PARTY_NOTICES.md` lists it.
- `src/ocrText.ts` exports `pickBetterRead` and
  `QUALITY_CASCADE_CONFIDENCE = 0.8`.

## Consequences

- Confident scans stay as fast as before; hard spines get a second-chance
  small-model read, and front-cover OCR runs on horizontal text instead of a
  sideways frame. Small crops are detected larger.
- APK/static assets grow by 12.5 MB; the small model loads lazily only when
  the cascade needs it or quality mode is requested.
- Still open from the OCR plan: a labeled real-photo eval set, comparing tiny
  vs small vs medium on it, title/author heuristics, box dedupe and optional
  model fine-tuning.
