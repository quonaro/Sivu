# 0045. OCR box dedupe, title scoring and ISBN extraction from OCR text

## Context

Detector output could contain overlapping boxes for the same line, and the
recognizer took the first six boxes in top-to-bottom order with no quality
filter. Title selection multiplied font size by line length, so a long author
line at a slightly smaller font could beat a short book title (for example
`Идиот` at 42 px vs `Фёдор Михайлович Достоевский` at 30 px). Finally, an
ISBN printed on a spine/cover was ignored by the automatic lookup even though
`lookupByISBN` already existed and is far more precise than free-text search.

## Options considered

1. **Leave box selection and title scoring as-is and rely on search ranking.**
   Cheaper, but duplicate boxes waste recognizer runs and feed duplicated text
   into `SpineRead`, and a wrong title field forces the user to edit it.
2. **Replace title selection with a trained line classifier.** Better in
   theory, but needs labels/data and a new model; not justified before
   measuring on a real eval set.
3. **Pure deterministic postprocessing: dedupe boxes, weight font size
   quadratically for the title, and extract checksum-valid ISBN-13 from OCR
   text before searching.** **Chosen.** No new models, fully testable in
   `ocrText.test.ts` / `isbnText.test.ts`.

## Decision

- `src/ocrText.ts`: `selectTextBoxes` filters tiny boxes, removes overlapping
  duplicates (overlap share > 0.55, keeping the higher detector score),
  returns reading order and caps at 8 boxes; `ocr.ts` uses it.
- `src/ocrText.ts`: title score is `fontSize² * confidence * (1 + length/40)`,
  so size dominates while length/confidence still break ties. Added a test
  for the long-author/short-title case.
- New `src/isbnText.ts`: `findISBN13(text)` scans OCR text for digit runs
  with spaces/hyphens, accepts a valid ISBN-13 starting with 978/979 or
  converts a valid ISBN-10, and rejects broken checksums.
- `src/useScanLookup.ts`: after OCR, if `findISBN13(read.text)` succeeds, it
  fills `form.isbn` (when empty) and calls `lookupByISBN` first; a hit fills
  metadata/cover directly and skips free-text search. Misses fall through to
  the existing query variants/ranking.

## Consequences

- Duplicate/overlapping boxes no longer duplicate recognized lines; title
  selection favors the visually largest line, matching spine typography.
- An ISBN read from the photo yields exact metadata/cover without fuzzy
  search; OCR typos in the check digit still safely fall back to text search.
- Actual barcode (EAN-13) decoding from back covers remains open; this only
  covers ISBN text that OCR recognizes.
