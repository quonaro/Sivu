# 0026. Cold-start boot splash and image preload gate

## Context

On a cold start the Android WebView/desktop page shows an empty themed frame
while the bundle loads, `initStore()` re-reads every SQLite collection and the
library mounts. After mount, all book photos (spine photos and covers stored as
data URLs or local assets) still have to decode, and `BookSpine` bakes the
anisotropic cover-edge strips asynchronously. On a library of dozens of books
this left a blank dark screen, then a shelf whose images popped in and swapped
from raw covers to strips after first paint.

## Options considered

1. **Only a native Android launch screen.** Static images cannot animate and
   do not cover the slow part (SQLite read + image decode), and browsers/desktop
   get nothing.
2. **Vue `<Suspense>` or an overlay rendered inside `App.vue`.** Appears only
   after the bundle and `initStore()` finish, which is exactly the blank period
   users complained about.
3. **Inline pre-paint splash in `index.html`, held until the shelf images are
   ready. Chosen.** It is painted on the first frame with no extra request,
   uses the cached theme already applied by the inline boot script, follows
   light/dark/preset/accent changes, and hands off to the app once both image
   decoding and cover strips complete.
4. **Block the app on every image with no timeout.** A single broken or hanging
   image would leave users stuck on the loader forever.

## Decision

- `index.html` owns the static boot screen (`#boot-splash`): a shelf of five
  CSS book spines that sway in a wave, an indeterminate accent progress rail
  and the Sivu wordmark. Its inline CSS reads the cached theme variables
  (`--color-app-*`, `--color-accent`) with mode-aware fallbacks and respects
  `prefers-reduced-motion`. The inline theme script also mirrors the resolved
  background into `--boot-bg`, so the splash matches preset backgrounds before
  `style.css` arrives.
- `src/boot.ts` owns the handoff: `bootImageSources()` collects the active
  wallpaper plus every mounted `<img>` source (deduplicated),
  `preloadImages()` decodes them via `Image.decode()`/load fallback,
  `waitForBootReady()` waits for those images and for in-flight cover strips
  with a shared 3 s cap, and `dismissBootSplash()` adds
  `.boot-splash--leaving` (opacity fade) then removes the node.
- `src/shelfCover.ts` tracks pending strip jobs (`waitForCoverStrips()`), so
  the shelf is revealed with prefiltered cover edges already baked instead of
  swapping images after the fade.
- `src/main.ts` mounts the app, waits one Vue tick, awaits `waitForBootReady()`
  with the active cabinet wallpaper and one more tick, then always dismisses
  the splash in a `finally` block. Nothing is fetched from a server; only local
  row data and bundled assets are decoded.

## Consequences

- No blank frame between the native launch screen/first HTML paint and the
  ready shelf; the loader animation stays visible during storage and image
  work, and fast warm loads show a brief fade instead of a blank flash.
- The boot wait is bounded: slow or broken images stop blocking after the 3 s
  timeout and the splash still leaves. Cover strips for off-screen cabinets are
  not waited for until they mount.
- The splash markup and CSS live inline in `index.html` before the bundle, so
  `src/boot.test.ts` checks the document structure/animations and the timer,
  deduplication, timeout and dismissal helpers.
