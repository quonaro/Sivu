# Sivu

Local-first book tracker and virtual shelf. Scan a book (spine photo or
barcode), put it on a wooden shelf, move it between shelves, track progress,
quotes and statistics. An offline-first hybrid app with **no backend**:
everything lives in SQLite on the device.

Stack: Vue 3 + TypeScript, Capacitor 8 (Android first), Go→WASM for pure
ISBN/image logic.

## Features

- Multiple shelves rendered as rows of face-out 3D books with covers, spine,
  page edge and thickness; covers come from Open Library or are generated from
  the title/author, and sizes follow the physical book dimensions.
- Add a book from the camera or gallery: the book outline is detected
  automatically (the frame snaps to it while the camera runs), then crop the
  spine, confirm the details.
- Metadata lookup by ISBN or title across Open Library, Internet Archive and
  optional Google Books (`VITE_GOOGLE_BOOKS_KEY`), with source badges and
  local caching; manual entry always works.
- Status (want / reading / finished), progress, page count, quotes.
- Statistics: books by status, pages read, reading minutes and days.
- Russian/English UI, JSON export/import, erase all data.
- Offline by design: no accounts, no cloud, no server.

## Build

Requires Node 24 + pnpm, Go (WASM engine), and for the APK: JDK 21 + Android SDK.

Tasks live in [`lota.yml`](lota.yml) and run with [lota](https://github.com/quonaro/lota):

```sh
lota install      # pnpm install
lota dev web      # vite on :7358, builds the WASM engine first
lota build web    # wasm + typecheck + vite build -> dist/
lota test         # vitest + go test
lota build apk    # debug APK
lota cap android  # sync + open Android Studio
```

Without lota use the `pnpm` scripts from `package.json`. In dev, `lota dev`
or `pnpm dev:demo` seeds 40 demo books of varied physical sizes into an empty
library (covers from Open Library live in `public/demo/covers/`).

## License

Sivu's own code is released under the [MIT License](LICENSE). Bundled model
weights and third-party dependencies are listed with their licenses and
notices in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md); license texts
are also bundled under `public/licenses/` (and inside the built app).

## Releases and updates

CI (`.github/workflows/ci.yml`) runs lint, typecheck, Vitest and Go tests on
pushes to `main` and pull requests. Pushing a `v*.*.*` tag on `main` triggers
`.github/workflows/release.yml`: it runs the tests, builds the web bundle and
WASM engine, signs the Android release APK with the keystore reconstructed from
GitHub secrets (`ANDROID_KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`,
`KEY_PASSWORD`), verifies the signature with `apksigner`, and publishes
`sivu-<tag>.apk` to GitHub Releases. `lota push v0.1.0` pushes `main` and the
tag in one go.

The app checks GitHub Releases on start and from Profile → «Обновления». On
Android it downloads the release APK into the app cache (progress in the
notification shade) and opens the system installer through the custom
`ApkInstaller` plugin; the first install needs «Установка из неизвестных
источников» allowed in system settings. Web builds open the release page.
Auto-update is for sideloaded APKs only — revisit before a store release.

## Status

Early scaffold: core library, scan/crop/confirm flow and local persistence are
implemented and tested. Spine OCR, barcode decoding and the native camera
plugin are still to come.

Conventions and architecture notes live in [AGENTS.md](AGENTS.md).
