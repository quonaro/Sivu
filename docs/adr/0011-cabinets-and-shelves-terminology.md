# 0011. Cabinets vs shelves terminology

## Context

The top-level named container (with wallpaper, rename/delete, and a book
placement picker) was called a "полка" (shelf) in the UI, while each horizontal
plank with book spines was also a shelf. Users expect the container with
wallpaper to be called a **шкаф** (cabinet), and **полка** (shelf) to mean the
plank where books actually stand.

## Decision

- Rename the UI term for the top-level `Shelf` entity to "шкаф" / "cabinet":
  picker title, create/rename/delete prompts, wallpaper title, book sheet
  field and the scan confirm action.
- Keep "полка" / "shelf" for the row/plank where books stand (the empty-state
  message and the `ShelfRow` visual).
- Default new cabinets are named "Мой шкаф" / fallback "Шкаф". On load, the
  legacy default name "Моя полка" is migrated to "Мой шкаф" and persisted.
- Code and storage identifiers (`Shelf`, `store.shelves`, `items.shelfId`,
  `shelves` collection, CSS `.shelf*`) stay unchanged to preserve existing
  saved libraries and backups. The UI terminology is the contract.

## Consequences

- Existing libraries keep their data and pick up the new terminology; only the
  untouched legacy default name is rewritten.
- Internal names no longer match the Russian UI term for the container; code
  comments and future features should treat a `Shelf` row as a cabinet that
  contains shelf planks.
- i18n keys keep the `shelf.*` namespace with updated Russian/English copy.
