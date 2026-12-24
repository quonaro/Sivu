# 0017. Paint cabinet wallpapers on the app shell, not inside the library view

## Context

The cabinet wallpaper was a `position: fixed` pseudo-element of the library
view (`.library--wallpaper::before`). The app switches views through a Vue
`<Transition mode="out-in">` whose enter state applies
`transform: translateY(6px)` to the view root. While a transform is active it
becomes the containing block for fixed descendants, so during every switch
back to the Library tab the backdrop was suddenly sized to the `.library`
viewport box (excluding the bottom nav and the safe-area padding) instead of
the full window. With `background-size: cover` that rescaled and re-cropped the
image, producing a visible zoom/jump on each tab switch. The view's
`isolation: isolate` also forced the tabbar to carry its own stacking order
just to stay above the backdrop.

## Options considered

1. **Remove the view-transition transform.** Keeps the backdrop inside the
   view, but leaves a fixed layer coupled to any future ancestor transform,
   filter or containment and keeps the tabbar/stacking workaround.
2. **Use an absolutely positioned background on the scrolling view.**
   Rejected: it scrolls with the shelf content and only covers the view box,
   not the status-bar and tabbar areas.
3. **Move the wallpaper layer to the always-mounted app shell.** **Chosen.**
   `App.vue` computes the active cabinet's wallpaper when the library view is
   shown and exposes `.app--wallpaper` plus `--wallpaper-layer`. The fixed
   `::before`/`::after` backdrop lives on `.app`, which is never transformed
   during tab transitions and creates a single `isolation: isolate` stacking
   context above its own background.

## Decision

- `App.vue` owns the wallpaper lookup (`wallpaperSource(activeCabinet)`),
  paper-wash gradient and `--wallpaper-layer` custom property; it only applies
  them while `store.view === 'library'`.
- `style.css` moves the backdrop and top safe-area wash rules from
  `.library--wallpaper` to `.app--wallpaper` and adds `isolation: isolate`
  to `.app`. The negative-z pseudo-elements paint above the app background
  and below all view content and the bottom nav.
- `LibraryView.vue` no longer knows about wallpapers; switching cabinets or
  changing a cabinet's wallpaper updates the app-shell backdrop reactively.
- Covered by `src/App.test.ts` (backdrop class/style follows the active
  view/cabinet and CSS keeps the fixed layer on the app shell) and
  `src/views/LibraryView.test.ts` (the view never owns a wallpaper backdrop).

## Consequences

- Tab switches no longer rescale, shift or crop the cabinet wallpaper, and
  the wallpaper stays pinned to the full window including safe-area and
  behind the tabbar.
- The backdrop appears immediately when entering the Library view and is
  removed when leaving it, independent of the view's transition lifecycle.
- Any future full-screen view can still stay opaque; only the Library view
  enables the app-shell wallpaper layer.
