# 0020. Responsive cabinet grid and viewport-scaled shelf books

## Context

On wide screens the library rendered only the active cabinet, stretched its
shelf rows across the whole viewport (about 2500 px), and kept shelf books at
phone pixel sizes. The result was one giant mostly-empty plank with a small
cluster of tiny books centered on it, and other cabinets were reachable only
through the cabinet picker. The user asked for adaptive layout where several
cabinets are visible at once and books are bigger.

## Options considered

1. **Scale the whole shelf with CSS transforms/zoom.** Simple visually, but
   hit-testing, drag ghosts, the 2D face projection matrices and shelf capacity
   would all diverge from the rendered size.
2. **Increase the global book constants.** Books grow on phones too and shelf
   capacity on narrow screens drops sharply; does not address the wide-screen
   layout or the full-width shelves.
3. **Responsive cabinet grid plus a shared viewport scale tier. Chosen.**
   Wide viewports render every cabinet in a CSS grid column sized like a phone
   shelf; narrow viewports keep the single active cabinet and picker. Books
   scale in the same pure helpers used by rendering and capacity so nothing
   clips.

## Decision

- **Wide layout breakpoint:** `WIDE_LAYOUT_MIN_WIDTH = 1100` in `src/shelf.ts`.
  `useShelfLayout()` exposes reactive `wide`, `scale` and `columns` (synced on
  resize). Below the breakpoint the library renders only the active cabinet's
  shelves with the existing cabinet picker title. At and above it, `LibraryView`
  shows one group of cabinets (sorted by `position`) through `CabinetPanel`.
- **Groups of cabinets sized by viewport width:** `columns = shelfColumns(width)`
  (2–6 depending on width). The ordered cabinets are sliced into groups of
  `columns` cabinets, one grid row per group, so the number of cabinets shown
  at once follows the screen width. The library header (`LibraryHeader`) no
  longer shows the active cabinet picker in wide mode; it shows segmented group
  tabs (`Шкафы 1–4`, `Шкафы 5–8`, or the cabinet name for a single leftover
  cabinet). Picking a group activates its first cabinet, so `activeCabinetId`
  always belongs to the visible group (new cabinets jump to their group,
  resize reclamps the group). The active cabinet is still used for adding
  shelves/books and cabinet operations; each panel header has an edit button
  that activates the cabinet and opens `ShelfPicker` for rename/delete/wallpaper.
- **Cabinet grid with own backgrounds and clear boundaries:**
  `.library__shelves--wide` is `repeat(auto-fill, minmax(520px, 1fr))` with
  16 px side padding and 16 px column gap. Each wide panel is a rounded
  (`20px`) card with a crisp `1px` ring (`box-shadow`, no layout width change),
  a 4 px separating halo and its **own** cabinet wallpaper:
  `CabinetPanel` resolves `wallpaperSource(cabinet.wallpaper)` into
  `--cabinet-wallpaper` with a dark readability scrim; cabinets without a
  wallpaper get a theme panel gradient. The library content is a full-height
  flex column and the wide shelf grid uses `flex: 1 0 auto` with stretched
  rows, so all panels in the group stretch from the tabs down to the bottom
  of the library view (and grow further only when their shelves need more
  room, scrolling the page). In wide mode `App.vue` stops painting
  the active cabinet wallpaper on the app shell (neutral backdrop) so panels
  read as distinct cabinets; narrow mode keeps the full-screen cabinet
  wallpaper. Inside each panel the heading uses white text over wallpaper and
  shelves remain the same `ShelfRow` components, so wood press, status
  filtering, drag/drop and the drop-ghost flight work across all visible
  cabinets. Clicking a panel (or its shelf) activates that cabinet. `auto-fill`
  keeps a single cabinet at one column width instead of stretching it across
  the whole desktop.
- **Capacity matches the grid:** pure helpers `shelfColumns(viewportWidth)` and
  `shelfColumnWidth(viewportWidth)` mirror the CSS grid math (16 px padding,
  16 px gap, 520 px minimum column, `auto-fill`). Store capacity and
  `reflowOverflowingShelves` use `shelfFitWidth(shelfColumnWidth(viewport))`
  instead of the full viewport, so books in a grid column fit its actual plank.
- **Book scale tiers:** `shelfScale(viewportWidth)` returns `1` below 1100 px,
  `1.35` from 1100 px, `1.6` from 1600 px and `1.85` from 2100 px.
  `shelfBookBox`, `shelfSpineBox`, `shelfBooksWidth`, `shelfHasRoom` and
  `shelfRows` accept an optional scale (default `1`, preserving existing
  callers/tests). `BookSpine` takes a `scale` prop used for its box,
  projection, cover-strip cache and `--book-scale` typography/padding;
  `ShelfRow` uses it for slot widths and both drop ghosts, and `LibraryView`
  passes it to the lifted book ghost. `BookFace` search thumbnails stay at
  their fixed 62×84 box.
- **Resize behaviour:** store capacity and reflow read the same viewport width
  and scale as `useShelfLayout`, so widening (fewer columns, larger scale) or
  narrowing triggers the existing `useShelfReflow` pass to split overflowing
  shelves inside the same cabinet.
- **Tests:** `shelf.test.ts` covers scale tiers, column math and scaled
  boxes/capacity; `store.test.ts` pins the wide-grid fit width and scale in
  shelf capacity; `LibraryView.test.ts` checks group paging by width, panel
  activation/settings, per-panel wallpapers, scaled slot widths, full-height
  panel stretching, absence of the active cabinet picker in wide mode, clear
  panel borders, and single-cabinet phone mode; `App.test.ts` checks the shell
  wallpaper is hidden in wide mode;
  `BookSpine.test.ts` checks the scaled box and CSS variables.

## Consequences

- On wide screens users see a group of cabinets side by side (group size
  follows viewport width, more cabinets page through the header tabs) with
  visibly larger books, each panel carrying its own wallpaper and a clear
  border, and no active-cabinet selector in the header.
- On phones and narrow windows the library retains the single active cabinet
  and cabinet picker flow unchanged.
- Shelf capacity, reflow and rendering share one source of truth for column
  width and book scale, so no horizontal scrolling or clipped spines are
  introduced when the viewport crosses a breakpoint or tier.
