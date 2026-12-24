# 0012. Custom cabinet wallpapers with crop preview

## Context

Built-in wallpapers are bundled WebP assets identified by a short id stored in
`shelf.wallpaper`. Users want to choose their own photo as a cabinet wallpaper,
select the 3:4 portrait crop interactively and see how it will look before
saving it. The app has no backend and stores each shelf as a JSON row in local
SQLite/IndexedDB.

## Options considered

1. **Store custom files separately in app storage.** Cleaner for huge images,
   but adds filesystem/Capacitor plumbing, cleanup on cabinet delete/replace and
   native/web divergence for a single small image.
2. **Store a cropped data URL in `shelf.wallpaper`.** Matches the existing
   pattern for book covers/spines (downscaled photos as data URLs), works
   offline, survives JSON export/import and needs no migration.
3. **Crop via CSS `background-position` only.** Cheap, but baking the crop into
   the stored image keeps the saved value stable across screen sizes and makes
   the wallpaper independent of future crop-frame changes.

## Decision

- `Shelf.wallpaper` accepts either a built-in id or a `data:image/...` URL.
  `wallpaperSource()` in `src/art.ts` resolves both; `wallpaperById()` remains
  for built-ins.
- `src/components/ShelfPicker.vue` adds a "Свои обои" upload tile next to the
  built-in swatches. Picking a file opens `WallpaperCropDialog.vue`.
- `WallpaperCropDialog.vue` shows a 3:4 crop frame (drag, pinch, wheel, slider
  zoom), a live mini preview with the library's paper wash over it, and writes
  the result to a 1080 × 1440 JPEG data URL (`quality 0.84`).
- Pure crop clamping/geometry/export logic lives in `src/wallpaper.ts`, covered
  by unit tests; the dialog and picker flow are covered by component tests.
- Built-in library grows to twenty watercolor-style wallpapers, all 1086 × 1448
  WebP and labelled via the `wallpaper.*` i18n keys.

## Consequences

- Custom wallpapers are per-cabinet and stored with the library data; replacing
  or removing the wallpaper overwrites/frees the row value, and no extra file
  lifecycle is needed.
- Large photos are decoded once in the browser and stored at 1080 × 1440 JPEG,
  keeping row size reasonable (hundreds of KB). If libraries grow with many
  custom wallpapers, moving images to app file storage can happen later behind
  the same `shelf.wallpaper` reference.
- Built-in assets add ~20 similar-sized WebPs to the bundle; all are imported
  by `art.ts` and displayed in one horizontally scrollable swatch row.
