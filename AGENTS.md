# Sivu

Local-first book tracker and virtual shelf: scan a book (spine photo or
barcode), put it on a shelf, move it between shelves, track reading progress,
quotes and statistics. An offline-first hybrid app with **no backend** — every
book, photo and reading session lives in SQLite on the device.

The app is called **Sivu** (Finnish for "page"). The app ID is `com.quonaro.sivu`
(debug builds install as `com.quonaro.sivu.dev`); the storage names (`bookshelf`
SQLite/IndexedDB, `bookshelf:` localStorage prefix) intentionally keep the old
name: changing them would lose the saved library.

Stack: Vue 3 + TypeScript, Capacitor 8 (Android first), Go→WASM for the
CPU-heavy pure logic (ISBN/barcode handling, image preprocessing). SQLite via
`@capacitor-community/sqlite`; IndexedDB/localStorage fallback in the browser,
same row layout as Vihko.

## Commands

- `pnpm install` — install deps
- `pnpm build:wasm` — build `public/engine.wasm` + copy `wasm_exec.js`
  (requires Go; `wasm_exec.js` lives at `$(go env GOROOT)/lib/wasm/`)
- `pnpm dev` — Vite dev server on :7358; `pnpm dev:demo` (and `lota dev`)
  also sets `VITE_DEMO_SEED=1`, seeding 40 demo books of varied sizes when the
  library is empty. Optional `VITE_GOOGLE_BOOKS_KEY` enables Google Books as a
  metadata provider (Open Library and Internet Archive work without keys)
- `pnpm build` — wasm + typecheck + `vite build` → `dist/`
- `pnpm typecheck` — vue-tsc (also typechecks `*.test.ts`)
- `pnpm lint` — Biome check (lint + format verify); `pnpm lint:fix` applies
  safe fixes; `pnpm format` formats only. Style: single quotes, no
  semicolons, trailing commas, 2-space indent, 100-col lines (`biome.json`).
- `pnpm test` — Vitest (jsdom); `pnpm test:go` — `go test` for the engine
- `pnpm cap:sync` / `cap:android` / `cap:ios` — build and sync/open the
  native projects (`cap:ios` needs macOS)
- Same commands are wrapped in `lota.yml` (`lota dev web`, `lota build apk`,
  `lota wasm`, `lota test`, `lota cap sync`, ...).

## Product scope

Screens cover the core scan-to-shelf flow:

1. **Scan** — camera preview with a dashed guide frame (narrow for the spine,
   cover portrait for front/back; icon `Корешок / Передняя / Задняя` side
   chips in the add flow on both capture and crop, so gallery photos keep the
   choice), "Совмести корешок с рамкой" / cover hint, gallery import,
   shutter.
2. **Crop** — "Границы снимка": four draggable corner handles, "Переснять" /
   "Готово".
3. **Recognize / confirm** — 3D book model built from the scanned spine with
   tappable front/back covers for taking photos (rotate, pinch zoom, pan,
   reset); title, author, binding; status segmented control (Хочу прочитать /
   Читаю / Прочитано); "Добавить и поставить на полку"; "Найти другую книгу";
   edit.
4. **Library** — "Моя библиотека" with shelf switcher, "N книг на полке",
   search, add, scan, rendered wooden shelves with real spines, bottom nav:
   Главная / Книги / Библиотека / Статистика / Профиль.
5. **Reading diary** — progress (page X of Y), notes, quotes, monthly stats
   (days read, time spent).

Out of scope: reading or listening to book contents, accounts, cloud sync,
social features.

## Architecture

- **No own backend.** Book metadata may be looked up from public APIs
  (Open Library / Google Books) directly from the app when online, and every
  result is cached in SQLite so the app stays fully usable offline. Picked
  Open Library covers are downloaded into the book row as downscaled data
  URLs. Never send the user's library, photos or reading data anywhere.
- **Storage** (`src/persistence.ts`) is the single source of truth: SQLite on
  native, IndexedDB in the browser, localStorage as the last-resort fallback
  for jsdom/locked-down browsers. Rows are written per entity (book, shelf,
  session, quote), not as one blob.
- **Go engine (`engine/`)** holds only pure, testable logic:
  `isbn.go` (normalize/validate ISBN-10/13, convert to ISBN-13),
  later barcode payload parsing and spine-image preprocessing kernels.
  `main.go` is the thin `js && wasm` binding registering `window.Engine`.
  Every engine function has a mirrored JS fallback in `src/engine/engine.ts`
  kept in lockstep and covered by parity tests.
- **Shelf rendering** is DOM/CSS first: shelf books are CSS 3D face-out boxes
  (cover, spine, page edge, back) sized from physical dimensions, so drag to
  move books and long-press to edit stay in DOM. three.js is lazy-loaded for
  the detailed single-book 3D preview (scan confirm and book sheet) and follows
  Vihko's render-on-demand `FramePump` pattern; a WebGL shelf scene is not
  used.
- **Graphics quality** (`renderQuality`, `coverQuality`: low / medium / high /
  ultra, default medium) lives in app settings and Profile, mirroring Vihko's
  render tiers and texture resolution knobs.
- **Recognition** is best-effort and always skippable: barcode (EAN-13 →
  ISBN-13) is the reliable path; spine OCR is a helper. Manual entry with
  just a title always works. No recognition result is ever required to add
  a book.

## Data model (SQLite)

Logical entities, one JSON row each (`collection` = entity name):

```
books(id, isbn13, title, author, publisher, year, pages, size, cover, coverBack,
      spine, status, rating, notes, currentPage, createdAt, updatedAt)
cabinets(id, name, position, wallpaper, lighting, createdAt)
shelves(id, cabinetId, position, wood, createdAt)
items(id, shelfId, bookId, position)      -- id = bookId: one shelf per book
sessions(id, bookId, startedAt, endedAt, pagesFrom, pagesTo)
quotes(id, bookId, page, text, note, createdAt)
settings(id: 'app', lang, detectModel, renderQuality, coverQuality)
```

A **cabinet** (`шкаф`) is the top-level container with its own background and
its own set of books; a **shelf** (`полка`) is a wooden row inside a cabinet.
Each book has exactly one item on one shelf, so a cabinet's books are the
books on all of its shelves. Overfull rows split into extra shelves inside the
same cabinet (`reflowOverflowingShelves`), never into continuation cabinets.
Legacy rows where `shelves` held cabinets are migrated on load by
`src/migrate.ts`; exports use `version: 2` with separate `cabinets` and
`shelves` arrays.

`status` is `want | reading | finished`. `size` is optional physical dimensions
in mm (`width`, `height`, `thickness`) used by shelf spines and the 3D book
mesh; missing values fall back to a 132 × 200 × 36 mm trade paperback. Photos
are kept as data URLs inside the row for now (small, downscaled); if the
library grows they should move to app storage referenced by path.

Physical layout: SQLite on native stores everything in
`rows(collection TEXT, id TEXT, data TEXT, PRIMARY KEY (collection, id))`;
IndexedDB (`bookshelf` db, `rows` store keyed `collection:id`) and the
localStorage fallback use the same collection/id shape, so the store code is
identical on every platform.

## Testing

Tests are required: every behaviour change must come with tests, and a
change is only done once `pnpm test`, `pnpm test:go`, `pnpm typecheck` and
`pnpm lint` are green.

- TS tests live next to sources as `*.test.ts` (Vitest + jsdom).
- Engine logic belongs in build-tag-free `.go` files so `go test` covers it;
  `main.go` keeps the wasm bindings only.
- The JS fallback must stay in lockstep with Go — update both sides plus the
  parity assertions in the same change.
- Persistence tests cover migration from an older schema version.

## Frontend

Mobile-first: design and implement for a phone screen and touch (safe-area
insets, bottom nav, drag on shelves), then adapt to larger screens. UI text
is Russian in the screenshots; the app is i18n'd (ru default, en) via
`vue-i18n` from the start.

## File size

- Go source files ~300 lines, below 400.
- Vue SFCs ~600 lines, below 700.
- Count physical lines; generated files are exempt. Split by responsibility
  before hitting the limit.

## Capacitor

- `appId`: `com.quonaro.sivu`, `webDir`: `dist`
- Native projects: `android/` (Gradle, Android SDK), `ios/` (Xcode, macOS only)
- Keep `allowBackup` false and `hasFragileUserData` true, as in Vihko.
- Camera/photo access goes through Capacitor plugins on native and
  `getUserMedia` / file input on the web.
- `plugins.CapacitorSQLite` encryption is off (we open `no-encryption`
  connections; see Vihko's `capacitor.config.ts` for why).
- Release signing: `android/app/build.gradle` uses `signingConfigs.release`
  when `android/keystore.properties` exists (gitignored; the `.jks` it points
  to, `android/app/sivu-release.jks`, is also gitignored — keep a backup) and
  falls back to the debug key otherwise. CI rebuilds both files from secrets
  `ANDROID_KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`
  and fails fast if any is missing. Debug builds get `applicationIdSuffix
  ".dev"` so they install alongside release `com.quonaro.sivu`.

## Self-update

`src/update.ts` checks `quonaro/Sivu` GitHub releases on start and from
Profile → «Обновления». On Android it downloads the release `.apk` asset via
`Filesystem.downloadFile` into the app cache (parent dir `updates/` must be
`mkdir`'d first — `recursive` is ignored on Android) and hands it to the
custom `ApkInstaller` plugin
(`android/app/src/main/java/com/quonaro/sivu/ApkInstallerPlugin.java`), which
fires the package-installer intent through FileProvider and mirrors progress
into the notification shade. Requires `REQUEST_INSTALL_PACKAGES` +
`POST_NOTIFICATIONS` and the “install unknown apps” toggle granted from
system settings (`openInstallSettings`). Works only for sideloaded distribution
— revisit before a Play Store release. See ADR 0039.

## Layout

- `index.html` — pre-paint boot splash (animated book spines + progress rail),
  cached-theme script and app mount
- `src/boot.ts` — cold-start handoff: preload/DOM image sources, wait for
  cover strips and dismiss the inline boot splash
- `engine/` — Go WASM logic (`isbn.go`, `detect.go`) + js/wasm bindings
  (`main.go`); detector fixtures in `engine/testdata/`
- `src/engine/` — wasm loader and JS fallback (`isbn.ts`, `detect.ts`, safe
  photo normalization `enhance.ts`) with
  parity tests; `rtmdet.ts` decodes our own RTMDet-R-tiny book detector
  (Apache-2.0) and `obb.ts` holds shared rotated-box/NMS helpers, `quad.ts`
  fits/snaps the crop quadrilateral, `mask.ts` picks the saliency region
- `src/restore.ts` + `src/restoreWorker.ts` — on-device cover and spine
  restoration: tiny NAFNet ONNX model (`public/models/sivu-cover-restore.onnx`,
  ~1.03M params, ~4.25 MB) in a dedicated worker on onnxruntime-web
  (WebGPU→WASM). The model predicts the restored 64×96 cover; `output − input`
  is upsampled and added to the classic-normalised full-res crop (≤1280 px);
  spines are letterboxed preserving aspect and only their centred strip
  residual is applied. Any failure returns null so that crop is kept;
  `preloadRestore()` warms it on the scan screen
- `src/harmonize.ts` — cross-side brightness/white-balance alignment for
  front/spine/back photos (bounded gains from midtone luma and bright neutral
  pixels, no re-encode when already matched); `src/scanPhotos.ts` and
  `src/bookPhotos.ts` wire restoration, replacement alignment and the book
  sheet action
- `training/` — local dataset generator, real-photo fetch (`fetch_wikimedia.py`,
  `fetch_photos.py`), labeler, RTMDet-R-tiny fine-tune (`train_rtmdet_r.py`,
  `rtmdet_r_tiny_sivu.py`) and ONNX export (`export_rtmdet_r_onnx.py`);
  cover-restoration pipeline: `fetch_covers.py` (Open Library covers),
  `restore_dataset.py` (synthetic degradations), `restore_lowres.py` (64×96
  pairs with classic normalization), `restore_arch.py` (MIT NAFNet-tiny),
  `train_restore.py`, `export_restore_onnx.py`;
  gitignored data/weights/venv, `public/models/sivu-rtmdet.onnx` is the
  shipped "Sivu" profile model (640 px, 1 class); `THIRD_PARTY_NOTICES.md`
  and `public/licenses/` carry the license notices
- `src/persistence.ts` — SQLite / IndexedDB / localStorage row store
- `src/store.ts` — reactive app state and actions (books, cabinets, shelves,
  items, sessions, quotes, settings)
- `src/migrate.ts` — converts legacy rows/backups where a cabinet and its shelf
  were one entity into separate cabinets and shelves
- `src/metadata.ts` — multi-source ISBN lookup and free-text search: Open
  Library + Internet Archive (keyless) and Google Books (keyless by default,
  `VITE_GOOGLE_BOOKS_KEY` adds a quota key), merged/deduped with `source`
  badges, per-provider timeout, results ranked by relevance
- `src/bookMatch.ts` — pure OCR/catalog matching: Latin/cyrillic homoglyph
  repair, search normalization, relevance scoring and ranking (used by
  `metadata.ts`, `ocrText.ts` and `useScanLookup.ts`)
- `src/ocr.ts` — on-device ONNX OCR: PP-OCRv6 detector, tiny/small Cyrillic
  recognizers (tiny first, small cascade below 0.8 confidence or quality mode),
  spine rotation vs upright cover OCR, crop upscaling; `src/ocrText.ts` holds
  pure CTC decode, imprint filtering, box dedupe and title/author parsing;
  `src/isbnText.ts` extracts checksum-valid ISBN-13 from OCR text
- `src/cover.ts` — downloads Open Library covers into compact data URLs (with
  large → medium → small fallback) so covers work offline
- `src/shelf.ts` — pure spine size/palette/drop-index helpers
- `src/shelfProject.ts` — fixed-camera 2D affine projection of shelf books
  (spine/cover/pages) so shelves paint flat while the drag ghost keeps CSS 3D
- `src/bookSize.ts` — physical book dimensions validation, fallbacks and 3D
  proportions
- `src/demo.ts` — 40-book dev seed catalog (covers in `public/demo/covers/`)
- `src/detection.ts` — frame smoothing and video→stage mapping for the scan
  preview
- `src/views/` — LibraryView, ScanView (capture → crop → confirm),
  StatsView, ProfileView
- `src/modalStack.ts` — layered dialog stack (topmost Escape, shared scroll
  lock)
- `src/update.ts` — GitHub release update check, APK download and the
  `ApkInstaller` native bridge; `AppUpdater` state shown in Profile and the
  bottom-nav profile dot
- `src/components/` — BookSpine, ShelfRow, CabinetPanel (cabinet heading +
  shelves; wide viewports render a width-sized group of cabinets as separate
  panels with their own wallpapers and borders), LibraryHeader (cabinet picker
  on narrow screens, cabinet-group tabs on wide screens, search/scan actions),
  ShelfPicker, BookSheet, Book3D (lazy 3D book preview), PhotoCropDialog
  (ONNX crop editor for cover/spine replacement), ScanConfirmPanel,
  Modal (universal dialog: bottom sheet below 768px, centred card above),
  BottomNav, AppIcon, PromptDialog
- `src/usePhotoCrop.ts` — shared crop editor state: four free corners, ONNX
  refinement via `detectForCrop`, manual corner drag and normalized warp
- `src/useShelfLayout.ts` — reactive viewport width/scale/columns/wide flag;
  wide viewports use `shelfScale` tiers so books are larger and page cabinets
  in groups of `shelfColumns(width)`, and capacity/reflow in `src/shelf.ts` +
  `src/store.ts` use the same column width and scale
- `src/quality.ts` — graphics/cover quality tiers shared by Profile and the
  3D viewer
- `src/three/` — book preview: `stage.ts` renderer/composer/FramePump,
  `bookScene.ts`, `bookTexture.ts` and pure `bookMath.ts` orbit/pan/zoom math

## Implemented so far

- Cold-start boot splash: the inline `index.html` loader paints with the cached
  theme before the bundle and stays up through `initStore()`, book photo decode
  and cover-strip baking (bounded by a 3 s timeout), then fades into the shelf.
- Library with multiple cabinets, each with its own background and shelves;
  each cabinet shows only its own books, rendered as wooden shelf rows and
  face-out 3D book boxes (cover photo or generated cover, spine/pages/back
  faces, physical sizes), search, cabinet create/rename/delete, add shelf rows,
  book move (drag with a mouse or immediate press-drag on touch/pen, shelf select in
  the book sheet).
- Scanner open: the preview shows as soon as the camera stream plays; live
  frames only gate detection/shutter (`cameraLive`). Model warm-up starts after
  the preview is visible, and on Android ORT's WASM proxy worker keeps session
  creation/inference off the UI thread (dedicated `ort` chunk; ADR 0047).
- Add flow: camera or gallery → the book outline is highlighted automatically
  in the live preview (spine, front or back cover); the photo is taken only on
  the shutter button → the crop starts on the highlighted rect (the models
  refine it only around that aim, using the same cover-capable detector as
  photo replacement) → quad crop with free corners, straightened into an
  upright image → confirm form with status, ISBN, multi-source lookup (Open
  Library + Internet Archive + optional Google Books; network optional, manual
  entry always works) → saved locally. A front/back side scan is stored as
  `cover` / `coverBack`; a spine scan keeps its OCR/aspect path.
- 3D book preview on confirm: scanned spine texture, tap front/back cover to
  take a photo (stored as `cover` / `coverBack`), orbit with inertia, pinch
  zoom + pan, wheel zoom, reset view, 2D fallback without WebGL.
- Cover and spine restoration: every crop gets the conservative classic pass
  (mild contrast/saturation/sharpen); covers and spines then run the tiny
  NAFNet model (progress overlay «Улучшаем фото…», WebGPU→WASM, falls back to
  the classic crop on failure/timeout), with spines letterboxed preserving
  aspect. Saving a book harmonizes brightness/white balance across the
  available front/spine/back photos, and replacing a side matches it to the
  stored sides. The book sheet action «Улучшить фото» re-runs spine restoration
  and side alignment for existing books; the original photo is not stored.
  See ADR 0046 and 0048.
- Book sheet: status, progress, page count, physical size (width × height ×
  thickness, mm), shelf, quotes, delete, plus a tappable preview that opens
  the 3D book viewer with size-aware geometry and front/back cover photos.
  Tapping a cover face or the spine replaces that photo through the same ONNX
  crop editor as scanning (auto-bounds + draggable corner points).
- Dev demo seed: `lota dev` / `pnpm dev:demo` fills an empty library with 40
  books across four shelves, each with a distinct physical format and an Open
  Library cover.
- Stats (books by status, pages read, reading minutes/days), profile with
  ru/en language, graphics/cover quality tiers, JSON export/import, erase-all.

Known gaps: spine OCR and barcode decoding, native camera plugin, reading
session logging UI, 3D shelf, cover/spine file storage instead of data URLs.

## Environment notes

- When the user says «пушить» / “push”, push via `lota push vX.Y.Z` with the
  next version tag (e.g. `v0.2.0`), not a plain `git push`: lota pushes `main`
  and the tag, which triggers the signed release workflow and GitHub release.
- Toolchain on this machine: Node 24, pnpm, Go, JDK 21, Android SDK at
  `~/Android/Sdk`. No macOS/Xcode, so iOS cannot be built here.
- UI verification: use the user's already running Chrome over CDP
  (`127.0.0.1:9222`) in background tabs; never steal focus.
