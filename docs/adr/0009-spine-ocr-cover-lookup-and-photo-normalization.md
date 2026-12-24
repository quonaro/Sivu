# 0009. Spine OCR, automatic cover lookup and print-ready photo normalization

## Context

The confirm screen showed the scanned spine stretched and zoomed in on the
3D book. Three separate causes stacked up:

1. `finishCrop()` passed a **pixel-space** quad to `quadSize()`, which already
   multiplies corners (shares of the photo) by the photo size. The spine aspect
   was therefore multiplied by the photo aspect a second time (a portrait
   photo shrank it by ~0.56), so the warped texture had the wrong proportions.
2. The 3D book always used the default 36 mm × 200 mm thickness, ignoring the
   scanned photo's real aspect. The texture was then drawn with an
   object-fit-cover crop, zooming the spine text until it was cut off.
3. After cropping, nothing read the title or searched for a cover
   automatically: the user had to type the title and press "Найти книгу".

The scanned photo also kept its original lighting: lamp gradients, shadows and
glare stayed on the spine texture, unlike the crisp high-contrast look the user
expects from a print-ready scan.

## Options considered

1. **Only fix the texture fit (letterbox the photo).** Hides the symptom but
   keeps the wrong physical thickness on the shelf and the low-contrast photo.
2. **Add a cloud OCR / vision API.** Better accuracy, but violates the
   local-first, no-backend rule: photos would leave the device.
3. **On-device PP-OCRv6 tiny Cyrillic recognizer + local photo normalization
   - automatic keyless metadata search.** **Chosen.** Everything stays on the
     device; the existing detector is reused to find lines, and the existing
     keyless providers supply covers.

## Decision

- **Correct geometry.** `finishCrop()` now gives `quadSize()` the share-space
  corners (pixel corners only go to `warpQuad()`). `bookSizeFromSpine()`
  (`src/bookSize.ts`) converts the warped spine aspect into the physical
  thickness (default 132 × 200 mm trim), and `ScanView` passes that `size` to
  `Book3D` and stores it with the book, so the 3D spine face, shelf box and
  texture all share one aspect and the photo is no longer cropped/stretched.
- **Photo normalization.** `src/engine/enhance.ts` / `engine/enhance.go`
  (integer parity, same fixture in both tests) removes flash glare without
  turning colours into cyan: the photo is split into a coarse grid and each
  cell's channel median gives the smooth surface + glare field (thin text
  vanishes in the median). The additive white specular part is estimated from
  the smoothed minimum channel above its baseline and subtracted; clipped
  glare cells borrow the diffuse chroma of the nearest non-glare cell. The
  smooth background is brightness-normalized, each pixel is reconstructed as
  corrected background + high-frequency detail from the original (white text
  survives; clipped highlights use neutral min-channel detail), then contrast
  is applied around the median with a mild saturation boost. The enhanced
  pixels are what gets stored as the spine texture and what OCR runs on.
- **On-device spine OCR.** `public/models/ppocrv6_tiny_rec_cyrillic.onnx`
  (2.5 MB, Apache-2.0, metrika-labs PP-OCRv6 tiny Cyrillic fine-tune of
  PaddlePaddle's model) plus its 850-character dictionary. `src/ocr.ts`
  rotates a tall spine frame a quarter turn so its text lines become
  horizontal, runs the existing PP-OCRv6 detector, recognizes every line in
  both 0° and 180° and keeps the higher-confidence result. Pure postprocessing
  (greedy CTC decode and title/author choice: largest line by font size ×
  length × confidence) lives in `src/ocrText.ts` with tests.
- **Automatic lookup flow.** After crop the confirm screen shows
  "Распознаю название…", fills title/author from OCR, and immediately calls
  `searchBooks()`. The first result with a cover is picked and downloaded; if
  nothing has a cover the normalized photo stays on the spine and the message
  says the photo is used. The OCR/lookup state lives in the
  `useScanLookup()` composable (`src/useScanLookup.ts`) so `ScanView.vue` stays
  below the SFC size limit. Manual editing and the "Найти книгу" button still
  work and cancel a late automatic result.
- The recognizer and its dictionary are fetched lazily on first OCR use and
  cached by the browser; any load/inference failure falls back to the manual
  form with a hint.

## Consequences

- Scanned spines render with the real physical thickness and no stretching or
  text cut-off in the 3D preview, book sheet and shelf.
- A photo of a spine yields an editable title/author and, when available, a
  real cover without any tap; offline or unknown books keep the cleaned photo.
- Adds one 2.5 MB model and a 5 KB dictionary to the app assets; inference is
  WASM on the single captured spine image, not per preview frame.
- The Go/JS enhancement parity is pinned by `engine/enhance_test.go` and
  `src/engine/enhance.test.ts`; OCR flow, aspect size and fallback are covered
  by `src/views/ScanView.test.ts`, `src/bookSize.test.ts` and
  `src/ocrText.test.ts`.
