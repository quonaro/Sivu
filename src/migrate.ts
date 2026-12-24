import type { Cabinet, Shelf, ShelfItem } from './types'
import { uid } from './uid'
import { normalizeShelfWood } from './wood'

/** A row saved by the old model where a cabinet and its shelf were one entity. */
export interface LegacyShelfRow {
  id: string
  name: string
  position?: number
  wallpaper?: string
  lighting?: string
  wood?: unknown
  createdAt?: number
}

export function isLegacyShelfRow(row: unknown): row is LegacyShelfRow {
  if (!row || typeof row !== 'object') return false
  const value = row as Record<string, unknown>
  return typeof value.name === 'string' && typeof value.cabinetId !== 'string'
}

export interface MigratedLibrary {
  cabinets: Cabinet[]
  shelves: Shelf[]
  items: ShelfItem[]
  /** Legacy rows to delete from the `shelves` collection. */
  removedShelfIds: string[]
  /** New cabinets that still need to be persisted. */
  addedCabinets: Cabinet[]
  /** New shelves that still need to be persisted. */
  addedShelves: Shelf[]
  /** Items whose `shelfId` changed and need to be persisted. */
  changedItems: ShelfItem[]
}

/**
 * Convert a legacy library where each `shelves` row was a cabinet with one
 * implicit shelf: the row becomes a cabinet, a new shelf inherits its wood
 * finish, and the cabinet's book items are re-pointed to that shelf.
 */
export function migrateLegacyShelves(
  rawCabinets: Cabinet[],
  rawShelves: unknown[],
  rawItems: ShelfItem[],
): MigratedLibrary {
  const cabinets = rawCabinets.map((cabinet) => ({ ...cabinet }))
  const shelves = rawShelves
    .filter((row): row is Shelf => !isLegacyShelfRow(row))
    .map((shelf) => ({ ...shelf }))
  const items = rawItems.map((item) => ({ ...item }))
  const legacyRows = rawShelves
    .filter(isLegacyShelfRow)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
  const removedShelfIds: string[] = []
  const addedCabinets: Cabinet[] = []
  const addedShelves: Shelf[] = []
  const changedItems: ShelfItem[] = []

  for (const row of legacyRows) {
    let cabinet = cabinets.find((entry) => entry.id === row.id)
    if (!cabinet) {
      cabinet = {
        id: row.id,
        name: row.name,
        position: row.position ?? cabinets.length,
        wallpaper: row.wallpaper,
        lighting: row.lighting,
        createdAt: row.createdAt ?? Date.now(),
      }
      cabinets.push(cabinet)
      addedCabinets.push(cabinet)
    }
    const shelf: Shelf = {
      id: uid('sh'),
      cabinetId: cabinet.id,
      position: shelves.filter((entry) => entry.cabinetId === cabinet.id).length,
      wood: row.wood === undefined ? undefined : normalizeShelfWood(row.wood),
      createdAt: cabinet.createdAt,
    }
    shelves.push(shelf)
    addedShelves.push(shelf)
    for (const item of items) {
      if (item.shelfId === row.id) {
        item.shelfId = shelf.id
        changedItems.push(item)
      }
    }
    removedShelfIds.push(row.id)
  }

  return {
    cabinets,
    shelves,
    items,
    removedShelfIds,
    addedCabinets,
    addedShelves,
    changedItems,
  }
}
