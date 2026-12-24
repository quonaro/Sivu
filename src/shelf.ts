/** Pure shelf-layout helpers (unit tested, no DOM). */
import { bookFaceRatios, resolveBookSize } from './bookSize'
import { SHELF_TURN_DEG } from './shelfCamera'
import type { BookSize } from './types'

/**
 * Fixed camera for standing shelf books: the angles are shared with the
 * wooden plank and the floating drag ghost (see shelfCamera.ts).
 */
export {
  SHELF_PERSPECTIVE,
  SHELF_PITCH_DEG,
  SHELF_TURN_DEG,
} from './shelfCamera'

export const MIN_BOOK_H = 136
export const MAX_BOOK_H = 200

/** Uniform display scale for physical book height on the shelf. */
export const SHELF_BOOK_HEIGHT_SCALE = 0.9

export interface ShelfBookBox {
  width: number
  height: number
  depth: number
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function roundPx(value: number): number {
  return Math.round(value * 100) / 100
}

/**
 * One uniform scale for the whole book on the shelf. Height is clamped to the
 * readable shelf range, then width and depth derive from the same physical
 * ratios (`bookFaceRatios`) as the UV unwrap and 3D preview, so a face photo
 * maps identically everywhere. `pages` is kept in the signature for callers
 * that still pass the full book metrics, but geometry comes from the physical
 * size (or the default trade paperback when the size is missing).
 */
function shelfPixelHeight(size: Partial<BookSize> | null | undefined, scale: number): number {
  const dims = resolveBookSize(size)
  const base = clamp(dims.height * SHELF_BOOK_HEIGHT_SCALE, MIN_BOOK_H, MAX_BOOK_H)
  return Math.max(1, Math.round(base * scale))
}

export function shelfBookBox(
  _pages?: number,
  size?: Partial<BookSize> | null,
  scale = 1,
): ShelfBookBox {
  const ratios = bookFaceRatios(size)
  // Both cover and spine dimensions are proportional to height, so one
  // uniform display height preserves every physical proportion.
  const height = shelfPixelHeight(size, scale)
  return {
    width: roundPx(height * ratios.cover),
    height,
    depth: roundPx(height * ratios.spine),
  }
}

/** Bounding size of the 3D book thumbnail in search results. */
export const THUMB_BOOK_H = 84
export const THUMB_BOOK_W = 62

/**
 * Face-out 3D book scaled to fit the search-result thumbnail box. Uses the
 * same physical cover/spine ratios as the shelf, UV unwrap and 3D preview, so
 * no face is independently clamped out of proportion.
 */
export function thumbnailBookBox(_pages?: number, size?: Partial<BookSize> | null): ShelfBookBox {
  const ratios = bookFaceRatios(size)
  const height = Math.min(THUMB_BOOK_H, THUMB_BOOK_W / ratios.cover)
  return {
    width: roundPx(height * ratios.cover),
    height: roundPx(height),
    depth: roundPx(height * ratios.spine),
  }
}

export interface ShelfSpineBox {
  /** Visible spine width (the book's thickness). */
  width: number
  height: number
  /** How far the front/back cover extends away from the spine. */
  depth: number
}

/**
 * Display size for a standing 3D book with its spine facing the viewer:
 * width and depth are the same uniform physical scale as `shelfBookBox`,
 * just with the spine facing the camera and the cover receding into it.
 */
export function shelfSpineBox(
  pages?: number,
  size?: Partial<BookSize> | null,
  scale = 1,
): ShelfSpineBox {
  const faceOut = shelfBookBox(pages, size, scale)
  return {
    width: faceOut.depth,
    height: faceOut.height,
    depth: faceOut.width,
  }
}

export interface ShelfBookMetrics {
  pages?: number
  size?: Partial<BookSize> | null
}

export const SHELF_SIDE_PADDING = 10
export const SHELF_ROW_PADDING_LEFT = 10
export const SHELF_ROW_PADDING_TOP = 12
export const SHELF_ROW_PADDING_BOTTOM = 36
export const SHELF_ROW_MIN_HEIGHT = 77
export const SHELF_PLANK_DEPTH = 160
export const SHELF_PLANK_INSET = 2
/** Projected overhang of the plank's top/right end past its front lip. */
export const SHELF_PLANK_END = Math.ceil(
  Math.tan((SHELF_TURN_DEG * Math.PI) / 180) * SHELF_PLANK_DEPTH,
)
export const SHELF_BOOKS_GAP = 8
export const SHELF_ROW_PADDING_RIGHT = SHELF_PLANK_INSET + SHELF_PLANK_END + SHELF_BOOKS_GAP

/**
 * Uniform row height for every shelf inside a cabinet, sized for the tallest
 * book the cabinet actually holds at the current scale plus vertical padding.
 * A shelf with no tall books does not reserve room for formats the cabinet
 * does not contain, so shelves stay dense while every row in the cabinet keeps
 * the same vertical rhythm. Empty cabinets fall back to the default book.
 */
export function shelfRowHeight(scale = 1, books: ShelfBookMetrics[] = []): number {
  let tallest = 0
  for (const book of books) {
    tallest = Math.max(tallest, shelfBookBox(book.pages, book.size, scale).height)
  }
  if (tallest <= 0) tallest = shelfBookBox(undefined, undefined, scale).height
  return Math.max(SHELF_ROW_MIN_HEIGHT, SHELF_ROW_PADDING_TOP + tallest + SHELF_ROW_PADDING_BOTTOM)
}

/**
 * Wide-screen layout switches from the single active cabinet with a picker to
 * a grid showing every cabinet at once. The constants below are shared with
 * `.library__shelves--wide` in style.css so capacity calculations match the
 * rendered grid column width exactly.
 */
export const WIDE_LAYOUT_MIN_WIDTH = 1100
export const LIBRARY_GRID_PADDING = 16
export const CABINET_GAP = 16
export const CABINET_MIN_WIDTH = 520

/** Number of cabinet columns in the wide grid (1 below the breakpoint). */
export function shelfColumns(viewportWidth: number): number {
  if (!(viewportWidth >= WIDE_LAYOUT_MIN_WIDTH)) return 1
  const inner = viewportWidth - 2 * LIBRARY_GRID_PADDING
  return Math.max(2, Math.floor((inner + CABINET_GAP) / (CABINET_MIN_WIDTH + CABINET_GAP)))
}

/** Width of a single cabinet column (the whole viewport in narrow mode). */
export function shelfColumnWidth(viewportWidth: number): number {
  const columns = shelfColumns(viewportWidth)
  if (columns <= 1) return Math.max(0, viewportWidth)
  const inner = viewportWidth - 2 * LIBRARY_GRID_PADDING
  return (inner - (columns - 1) * CABINET_GAP) / columns
}

/** Book scale tier: books grow on wide screens so shelves do not look empty. */
export function shelfScale(viewportWidth: number): number {
  if (!(viewportWidth >= WIDE_LAYOUT_MIN_WIDTH)) return 1
  if (viewportWidth >= 2100) return 1.42
  if (viewportWidth >= 1600) return 1.28
  return 1.15
}

/**
 * Usable width for a row of spines inside a shelf of `viewportWidth` px:
 * `.shelf` keeps 10px padding on each side and `.shelf__row` adds 10px left
 * padding plus enough right padding (plank inset + projected right end + gap)
 * so the whole 3D plank fits inside the clipped shelf and books stop just
 * short of its front edge instead of overlapping the end face.
 */
export function shelfFitWidth(viewportWidth: number): number {
  const chrome = 2 * SHELF_SIDE_PADDING + SHELF_ROW_PADDING_LEFT + SHELF_ROW_PADDING_RIGHT
  return Math.max(0, viewportWidth - chrome)
}

/** Total spine width of the books currently standing on a shelf row. */
export function shelfBooksWidth(books: ShelfBookMetrics[], scale = 1): number {
  return books.reduce((sum, book) => sum + shelfSpineBox(book.pages, book.size, scale).width, 0)
}

/** Whether `candidate` still fits into `availableWidth` next to `books`. */
export function shelfHasRoom(
  books: ShelfBookMetrics[],
  candidate: ShelfBookMetrics,
  availableWidth: number,
  scale = 1,
): boolean {
  return (
    shelfBooksWidth(books, scale) + shelfSpineBox(candidate.pages, candidate.size, scale).width <=
    availableWidth
  )
}

/**
 * Split books into row-sized groups in their original order so each group fits
 * `availableWidth`. A single book wider than the row still gets its own group
 * instead of being dropped or looping forever.
 */
export function shelfRows<T extends ShelfBookMetrics>(
  books: T[],
  availableWidth: number,
  scale = 1,
): T[][] {
  const rows: T[][] = []
  let row: T[] = []
  let width = 0
  for (const book of books) {
    const spine = shelfSpineBox(book.pages, book.size, scale).width
    if (row.length > 0 && width + spine > availableWidth) {
      rows.push(row)
      row = []
      width = 0
    }
    row.push(book)
    width += spine
  }
  if (row.length > 0) rows.push(row)
  return rows
}

function hash(seed: string): number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export interface SpinePalette {
  from: string
  to: string
  ink: string
  accent: string
}

const PALETTES: Array<[number, number, number]> = [
  [350, 45, 32], // wine
  [28, 42, 42], // cocoa
  [150, 22, 32], // forest
  [210, 30, 36], // navy
  [42, 45, 48], // ochre
  [265, 22, 38], // plum
  [188, 22, 34], // teal
  [12, 40, 44], // terracotta
]

/** Deterministic spine palette from a title/author seed. */
export function spinePalette(seed: string): SpinePalette {
  const [h, s, l] = PALETTES[hash(seed) % PALETTES.length]
  return {
    from: `hsl(${h} ${s}% ${l + 8}%)`,
    to: `hsl(${h} ${s}% ${l}%)`,
    ink: `hsl(${h} ${Math.min(s + 10, 60)}% 92%)`,
    accent: `hsl(${(h + 40) % 360} ${s + 15}% 70%)`,
  }
}

export interface Rect {
  left: number
  right: number
}

/**
 * Drop index for a pointer x over a row of spines: the number of spines whose
 * center is left of the pointer.
 */
export function insertIndexAt(x: number, rects: Rect[]): number {
  let index = 0
  for (const rect of rects) {
    if (x > (rect.left + rect.right) / 2) index++
    else break
  }
  return index
}

/** Clamp an index into [0, length]. */
export function clampIndex(index: number, length: number): number {
  return Math.max(0, Math.min(length, Math.trunc(index)))
}

export const SHELF_TITLE_FONT_MAX = 25
export const SHELF_TITLE_FONT_MIN = 13

/**
 * Largest integer font size (px) in [MIN, MAX] at which a shelf title that
 * measures `needed` px at MAX font size fits into `available` px. Font metrics
 * scale linearly with the font size, so one proportional step is enough; if
 * the title still overflows at MIN the label falls back to an ellipsis.
 */
export function fitShelfTitleSize(available: number, needed: number): number {
  if (!(available > 0) || !(needed > 0) || needed <= available) return SHELF_TITLE_FONT_MAX
  const scaled = Math.floor((SHELF_TITLE_FONT_MAX * available) / needed)
  return Math.max(SHELF_TITLE_FONT_MIN, Math.min(SHELF_TITLE_FONT_MAX, scaled))
}
