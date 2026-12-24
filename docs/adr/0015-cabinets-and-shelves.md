# 0015. Cabinets contain shelves; each cabinet owns its set of books

## Context

The previous model used one `Shelf` row for both concepts: a cabinet (the
named container with a wallpaper, rename/delete and a book picker entry) and
the horizontal plank inside it where books stand. The UI displayed every
cabinet as a single row at once, and overflowing books were split into
"continuation cabinets" (`Мой шкаф 2`). The product model is different:

- a **cabinet** (`шкаф`) is the top-level container with its own background
  and its own set of books;
- a **shelf** (`полка`) is a row inside a cabinet; a cabinet can have several
  shelves.

## Options considered

1. **Keep one entity and only rename UI copy.** Minimal churn, but books,
   wallpapers, wood finishes and overflow rows stay entangled, and a cabinet
   cannot hold multiple shelf rows.
2. **Split into `Cabinet` and `Shelf` entities, keep migration automatic.**
   Each cabinet has its own shelf rows; each shelf has its own wood finish;
   books live on items pointing to a shelf, so a cabinet's books are the books
   on its shelves. Legacy rows and v1 backups convert on load.
3. **Separate file storage / nested JSON blobs.** Unnecessary: the row store
   already handles independent collections and JSON migration.

## Decision

Option 2.

- Data model:
  - `cabinets(id, name, position, wallpaper?, lighting?, createdAt)` in the
    `cabinets` collection;
  - `shelves(id, cabinetId, position, wood?, createdAt)` in the `shelves`
    collection;
  - `items(id = bookId, shelfId, bookId, position)` still gives every book
    exactly one shelf; a cabinet's books are the items on its shelves.
- Store state uses `store.cabinets`, `store.shelves` and
  `store.activeCabinetId`. Api split:
  `addCabinet`/`renameCabinet`/`removeCabinet`/`setCabinetWallpaper` for
  cabinets; `addShelf`/`setShelfWood` for shelves; `cabinetShelves`,
  `cabinetBooks`, `cabinetBookIds`, `shelfBooks`, `shelfBookIds` for lookups.
- `addBook` without an explicit shelf picks the first shelf of the active
  cabinet with room and appends a new shelf to that cabinet when all are full.
  Passing an explicit full shelf still rejects with the `shelf.full` toast.
  `moveBook` (drag/reorder on a visible shelf) keeps the capacity check;
  `moveBookToCabinet` (used by the book sheet cabinet select) finds/creates a
  shelf in the target cabinet. `removeCabinet` moves its books into the
  fallback cabinet before deleting its shelves.
- `reflowOverflowingShelves` now splits overflowing rows into **additional
  shelves inside the same cabinet** instead of continuation cabinets. Extra
  shelves inherit the source shelf's wood finish.
- `LibraryView` renders only the active cabinet's shelves with that cabinet's
  wallpaper and count. A second dashed action adds a shelf inside the active
  cabinet; creating a new cabinet switches to it. `ShelfPicker` manages
  cabinets (books count per cabinet, wallpaper, rename/remove). `BookSheet`
  selects the target cabinet rather than a shelf.
- Migration is automatic for stored rows and v1 JSON backups: each legacy
  `shelves` row with a `name` becomes a `Cabinet` with the same id and
  wallpaper, one new `Shelf` inheriting its `wood`, and its items are
  re-pointed to that shelf (`src/migrate.ts`). The legacy default name
  `Моя полка` still migrates to `Мой шкаф`. Exports are bumped to `version: 2`
  with separate `cabinets` and `shelves` arrays; importing still accepts v1.

## Consequences

- Cabinets and shelves are distinct persisted entities, and a cabinet can hold
  several shelf rows with independent wood finishes.
- Switching cabinets shows that cabinet's own books and background; books
  placed in other cabinets are not rendered in the active one.
- Supersedes the continuation-cabinet part of ADR 0013: overflow stays inside
  the cabinet as extra shelves, while the width limit and no-horizontal-scroll
  rules remain.
- Covered by `src/store.test.ts` (migration, capacity, reflow, backup),
  `src/views/LibraryView.test.ts`, `src/components/ShelfPicker.test.ts`,
  `src/components/BookSheet.test.ts`, `src/components/ShelfWoodPicker.test.ts`
  and the existing shelf layout tests.
