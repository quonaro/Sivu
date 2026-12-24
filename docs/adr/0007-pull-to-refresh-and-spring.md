# 0007. Pull-to-refresh wrapper and smoother shelf scrolling

> Superseded by ADR 0034: pull-to-refresh was removed completely. The smoother
> shelf scrolling fixes described below remain in place. This document is kept
> for history.

## Context

Vertical scrolling on the library page felt broken on phones: book spines had
`touch-action: pan-x`, so swiping vertically with a finger on a book did not
scroll the page — gesture after gesture got swallowed by the shelf row. The
wallpaper background also used `background-attachment: local` on the scrolling
container, which repainted the image while scrolling. Pages had no shared way
to refresh their local data with a pull gesture.

## Options considered

1. **Add pull-to-refresh inside each view separately.** Simple per page, but
   duplicates the gesture, indicator and i18n logic and makes behaviour drift
   between Library, Stats and Profile.
2. **Use a native WebView refresh / third-party widget.** Native Android
   swipe-refresh cannot easily live inside the Vue scroll container and would
   split web and native behaviour.
3. **A single `RefreshView` component that owns the `.view` scroll container.**
   **Chosen.** Every scrollable page wraps its content with it and passes an
   async `onRefresh` callback; the store gains `reloadStore()` to re-read all
   row collections while preserving navigation state.

## Decision

- `src/components/RefreshView.vue` renders the page's `.view` scroll container,
  an indicator and the content wrapper. A downward touch gesture at
  `scrollTop === 0` pulls the content with rubber-band resistance; releasing
  past the threshold awaits `onRefresh`, then shows "Обновлено" briefly.
- The pull is a spring: content compresses slightly (`scale`) as it is pulled
  and the offset animates back/runs to the hold position with an underdamped
  spring (rAF, stiffness 200, damping 16), so release gives a small bounce.
  `prefers-reduced-motion` skips the animation. The gesture never arms while a
  book is being dragged (`body.book-dragging`).
- `reloadStore()` re-reads books, shelves, items, sessions, quotes and settings
  from the active row store, keeps `activeShelfId`/`activeBookId` when they
  still exist, and falls back to a default shelf if storage is empty.
- Books use `touch-action: pan-x pan-y` so vertical swipes over a spine scroll
  the page while horizontal swipes still scroll the shelf. Shelf rows set
  `overscroll-behavior-x: contain`; the wallpaper is fixed to the scroller
  (`background-attachment: scroll`) to avoid per-frame repaint.
- Library, Stats and Profile use `RefreshView`; the camera screen keeps the
  plain `.view` container because it is not a scrollable list page.
- i18n gains the `refresh.*` strings in Russian and English.

## Consequences

- Every list-like page gets the same pull-to-refresh affordance and can pass a
  different async action later without touching the gesture code.
- Scrolling over shelf books works vertically and horizontally without
  fighting the touch-action hint or the long-press reorder gesture.
- Covered by `src/components/RefreshView.test.ts`,
  `src/views/LibraryView.test.ts` and `src/store.test.ts`.
