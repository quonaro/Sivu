export type BookStatus = 'want' | 'reading' | 'finished'

/** Cover material of a book: matte paper grain, glossy smooth or comic dots. */
export type CoverTexture = 'paper' | 'smooth' | 'comic'
export const COVER_TEXTURES: CoverTexture[] = ['paper', 'smooth', 'comic']

/** Preset page-block colors of a book: natural paper shades or painted edges. */
export type PageColorPreset = 'white' | 'cream' | 'aged' | 'gray' | 'black'
/** Page-block color: a preset or a custom `#rrggbb` tint. */
export type PageColor = PageColorPreset | `#${string}`
export const PAGE_COLORS: PageColorPreset[] = ['white', 'cream', 'aged', 'gray', 'black']

/** Detection profile: quality, balanced (default), speed or own Sivu model. */
export type DetectModel = 'quality' | 'balanced' | 'speed' | 'sivu'

export type AccentKey =
  | 'burgundy'
  | 'orange'
  | 'violet'
  | 'blue'
  | 'emerald'
  | 'pink'
  | 'amber'
  | 'cyan'

export type PresetKey = 'default' | 'nord' | 'solarized' | 'contrast' | 'warm'

export type ThemeMode = 'dark' | 'light' | 'system'

/** Preset wood species offered for shelf planks. */
export type ShelfWoodPreset = 'oak' | 'walnut' | 'cherry' | 'birch' | 'ash' | 'ebony'

/** Wood finish of the wooden shelf plank: a preset species or a custom `#rrggbb` color. */
export type ShelfWood = ShelfWoodPreset | `#${string}`

/** Physical book dimensions in millimetres. */
export interface BookSize {
  /** Front cover width. */
  width: number
  /** Front cover height. */
  height: number
  /** Spine thickness. */
  thickness: number
}

export interface Book {
  id: string
  isbn13?: string
  title: string
  author?: string
  publisher?: string
  year?: number
  pages?: number
  /** Physical dimensions; the shelf and 3D preview fall back to page count/defaults. */
  size?: BookSize
  /** Front cover image (data URL or file path). */
  cover?: string
  /** Cover material; absent in older rows and defaults to paper. */
  coverTexture?: CoverTexture
  /** Page-block color; absent in older rows and defaults to cream. */
  pageColor?: PageColor
  /** Photo of the back cover, taken from the 3D preview. */
  coverBack?: string
  /** Photo of the user's copy spine. */
  spine?: string
  status: BookStatus
  rating?: number
  notes?: string
  currentPage?: number
  createdAt: number
  updatedAt: number
}

/** A cabinet (шкаф): the top-level container with its own background and shelves. */
export interface Cabinet {
  id: string
  name: string
  position: number
  wallpaper?: string
  lighting?: string
  createdAt: number
}

/** A wooden shelf (полка) inside a cabinet that holds one row of books. */
export interface Shelf {
  id: string
  cabinetId: string
  position: number
  wood?: ShelfWood
  createdAt: number
}

/** A book's place on a shelf. `id` equals the book id: one shelf per book. */
export interface ShelfItem {
  id: string
  shelfId: string
  bookId: string
  position: number
}

export interface ReadingSession {
  id: string
  bookId: string
  startedAt: number
  endedAt: number
  pagesFrom?: number
  pagesTo?: number
}

export interface Quote {
  id: string
  bookId: string
  page?: number
  text: string
  note?: string
  createdAt: number
}

export type PhotoSide = 'front' | 'back' | 'spine'

/** Book photo being replaced through the full scanner flow. */
export interface PhotoEditTarget {
  bookId: string
  side: PhotoSide
}

export interface BookInput {
  title: string
  author?: string
  isbn13?: string
  publisher?: string
  year?: number
  pages?: number
  size?: BookSize
  cover?: string
  coverTexture?: CoverTexture
  pageColor?: PageColor
  coverBack?: string
  spine?: string
  status?: BookStatus
}
