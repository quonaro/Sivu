# 0008. Multi-source book metadata lookup

## Context

Metadata lookup only called Open Library. Russian ISBNs are often absent there
and some works have no cover; one provider going down or missing an edition
left the scan form with nothing. The app has no backend, so any extra provider
has to be callable directly from the client and keep every result cached
locally.

## Options considered

1. **Keep Open Library only.** No extra config, but Russian editions stay
   patchy.
2. **Add Google Books as the only replacement.** Best Russian edition
   coverage, but requires an API key and its quota/availability is outside our
   control.
3. **Provider chain with Open Library + optional Google Books + Internet
   Archive.** **Chosen.** Open Library stays the keyless default, Google Books
   joins when a key is configured, and Internet Archive is a free no-key
   fallback (including public-domain scans).

## Decision

- `src/metadata.ts` has one mapper per provider, all returning the same
  `Metadata` shape with `source: 'google' | 'openlibrary' | 'archive'`.
- `lookupByISBN` tries Google Books (only when `VITE_GOOGLE_BOOKS_KEY` is set)
  → Open Library → Internet Archive, returning the first complete result.
- `searchBooks` queries enabled providers in parallel, merges by normalized
  title (priority Google → Open Library → Internet Archive) and fills missing
  fields from duplicates; results are capped at 8.
- Internet Archive uses `advancedsearch.php` with `mediatype:texts` and covers
  from `https://archive.org/services/img/{identifier}`; ISBN lookup uses the
  `isbn:` index.
- The scan results show a source badge per row via i18n keys
  `scan.sources.*`.
- Covers still go through `downloadCover()`: Open Library covers support CORS
  and become offline data URLs; Google/Internet Archive covers stay remote
  URLs when their hosts do not allow canvas/fetch caching.

## Consequences

- Without env vars the app automatically has two keyless sources; adding
  `VITE_GOOGLE_BOOKS_KEY` turns on the third without code changes.
- Each provider fails soft (network/HTTP errors return `null`/`[]`), so manual
  entry and remaining providers keep working offline or when one service is
  down.
- Covered by `src/metadata.test.ts` and
  `src/components/ScanConfirmPanel.test.ts`.
