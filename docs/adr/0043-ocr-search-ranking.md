# 0043. OCR query variants and relevance ranking for catalog search

## Context

After a spine or cover scan, OCR recognition fills the title/author fields and
`useScanLookup` immediately searched catalogs with `read.text` — every
recognized line joined together, including author, series and publisher
imprints. Results from Google Books, Open Library and Internet Archive were
merged in provider order (`mergeMetadata`) and the first result with a cover
was autofilled, even when its title did not match the recognized one. Loose
OCR text plus provider-order selection made wrong covers common; the Internet
Archive client also required every query word as a literal substring, so one
OCR typo dropped a real match.

## Options considered

1. **Only improve the OCR model (larger ONNX recognizer).** Helps recognition
   but does not fix junk queries, provider-order results or silent wrong
   autofills; needs a new model download and latency budget.
2. **Show every provider's raw results and drop autofill.** Safe but slower to
   use and loses the one-tap scan-to-shelf flow.
3. **Generate clean query variants, rank all candidates by similarity to the
   OCR text and gate autofill on confidence.** **Chosen.** Pure TypeScript,
   no new models or network providers, testable offline.

## Decision

- New `src/bookMatch.ts`: `fixHomoglyphs` repairs Latin lookalikes inside
  Cyrillic words only, `normalizeForSearch` lowercases/folds `ё`/strips
  punctuation, `tokenSimilarity` is prefix + Levenshtein based, and
  `matchScore` combines title coverage, author coverage, character similarity
  and exact/contains bonuses. `rankMetadata` sorts by score, then cover/pages
  as tiebreak, preserving provider order for equal results.
- `src/ocrText.ts`: `cleanLine` applies homoglyph repair; `parseSpineRead`
  drops publisher imprints (`isImprintLine`) from title/author/query while
  keeping an imprint-only line as fallback; `searchQueries` returns
  title+author, title-only and full-text variants without duplicates.
- `src/useScanLookup.ts`: tries those queries sequentially, ranks results
  against the recognized title/author, stops at the first confident hit
  (`matchScore >= 0.6`) and autofills only when confident. Low-confidence
  results are shown as choices (`scan.chooseMatch`) without overwriting OCR
  fields or downloading a wrong cover.
- `src/metadata.ts`: per-provider `fetchCatalog` timeout (6 s), Google Books
  queried without a key (the key is still appended when configured), Internet
  Archive accepts fuzzy/partial term matches instead of requiring all terms as
  substrings and searches creator as well as title, and `searchBooks` ranks
  merged results against the query.

## Consequences

- OCR scans with publisher noise or one typo now find the right book more
  often, exact matches beat prettier unrelated covers, and wrong autofills
  become a visible candidate list instead of silent corruption.
- Google Books is now queried without a key too (quota-limited), adding
  latency only up to the per-provider timeout; all requests remain best-effort
  and offline/manual flows are unchanged.
- Covered by `src/bookMatch.test.ts`, `src/ocrText.test.ts`,
  `src/metadata.test.ts` and `src/views/ScanView.test.ts`.
