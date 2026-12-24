import { computed, reactive } from 'vue'
import { normalizeBookSize } from './bookSize'
import { DEMO_BOOKS, DEMO_CABINETS, type DemoCabinetKey } from './demo'
import { i18n } from './i18n'
import { resolveCoverTexture } from './material'
import { migrateLegacyShelves } from './migrate'
import { resolvePageColor } from './pageColor'
import { openRowStore, type RowStore } from './persistence'
import { parseQuality, type Quality } from './quality'
import {
  clampIndex,
  shelfColumnWidth,
  shelfFitWidth,
  shelfHasRoom,
  shelfRows,
  shelfScale,
} from './shelf'
import {
  DEFAULT_ACCENT,
  DEFAULT_PRESET,
  DEFAULT_THEME_MODE,
  parseAccent,
  parsePreset,
  parseThemeMode,
} from './theme'
import type {
  AccentKey,
  Book,
  BookInput,
  BookStatus,
  Cabinet,
  CoverTexture,
  DetectModel,
  PageColor,
  PhotoEditTarget,
  PresetKey,
  Quote,
  ReadingSession,
  Shelf,
  ShelfItem,
  ShelfWood,
  ThemeMode,
} from './types'
import { uid } from './uid'
import { normalizeShelfWood } from './wood'

export type View = 'library' | 'scan' | 'stats' | 'profile'

export interface AppSettings {
  id: 'app'
  lang: 'ru' | 'en'
  detectModel: DetectModel
  renderQuality: Quality
  coverQuality: Quality
  themeMode: ThemeMode
  accent: AccentKey
  preset: PresetKey
}

function defaultSettings(): AppSettings {
  return {
    id: 'app',
    lang: 'ru',
    detectModel: 'sivu',
    renderQuality: 'medium',
    coverQuality: 'medium',
    themeMode: DEFAULT_THEME_MODE,
    accent: DEFAULT_ACCENT,
    preset: DEFAULT_PRESET,
  }
}

function parseDetectModel(value: unknown): DetectModel {
  return value === 'quality' || value === 'balanced' || value === 'speed' ? value : 'sivu'
}

interface State {
  ready: boolean
  view: View
  query: string
  activeCabinetId: string
  activeBookId: string | null
  /** Set while the scanner replaces a photo of an existing book. */
  photoEdit: PhotoEditTarget | null
  books: Book[]
  cabinets: Cabinet[]
  shelves: Shelf[]
  items: ShelfItem[]
  sessions: ReadingSession[]
  quotes: Quote[]
  settings: AppSettings
  toast: string | null
}

export const store = reactive<State>({
  ready: false,
  view: 'library',
  query: '',
  activeCabinetId: '',
  activeBookId: null,
  photoEdit: null,
  books: [],
  cabinets: [],
  shelves: [],
  items: [],
  sessions: [],
  quotes: [],
  settings: defaultSettings(),
  toast: null,
})

let db: RowStore | null = null

const COLLECTIONS = [
  'books',
  'cabinets',
  'shelves',
  'items',
  'sessions',
  'quotes',
  'settings',
] as const
type Collection = (typeof COLLECTIONS)[number]

function plain<T>(row: T): T {
  return JSON.parse(JSON.stringify(row))
}

async function save(collection: Collection, row: { id: string }): Promise<void> {
  try {
    // Vue reactive proxies are not structured-cloneable (IndexedDB) - persist plain JSON.
    await db?.put(collection, plain(row))
  } catch (error) {
    console.error(`bookshelf: failed to save ${collection}`, error)
  }
}

async function drop(collection: Collection, id: string): Promise<void> {
  try {
    await db?.del(collection, id)
  } catch (error) {
    console.error(`bookshelf: failed to delete ${collection}`, error)
  }
}

let toastTimer: ReturnType<typeof setTimeout> | undefined

export function toast(message: string): void {
  store.toast = message
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    store.toast = null
  }, 2500)
}

async function readStore(adapter: RowStore): Promise<void> {
  const loaded = await Promise.all(COLLECTIONS.map(async (c) => [c, await adapter.all(c)] as const))
  const data = new Map(loaded)
  const rawBooks = (data.get('books') ?? []) as Book[]
  const rawCabinets = (data.get('cabinets') ?? []) as Cabinet[]
  const rawShelves = (data.get('shelves') ?? []) as unknown[]
  const rawItems = (data.get('items') ?? []) as ShelfItem[]
  const rawSessions = (data.get('sessions') ?? []) as ReadingSession[]
  const rawQuotes = (data.get('quotes') ?? []) as Quote[]
  const savedSettings = (data.get('settings') ?? []) as Array<AppSettings & { id: string }>

  const migrated = migrateLegacyShelves(rawCabinets, rawShelves, rawItems)
  if (migrated.removedShelfIds.length) {
    for (const id of migrated.removedShelfIds) await adapter.del('shelves', id)
    for (const cabinet of migrated.addedCabinets) {
      await adapter.put('cabinets', plain(cabinet))
    }
    for (const shelf of migrated.addedShelves) await adapter.put('shelves', plain(shelf))
    for (const item of migrated.changedItems) await adapter.put('items', plain(item))
  }

  // Every cabinet always has at least one shelf row.
  for (const cabinet of migrated.cabinets) {
    if (migrated.shelves.some((shelf) => shelf.cabinetId === cabinet.id)) continue
    const shelf: Shelf = {
      id: uid('sh'),
      cabinetId: cabinet.id,
      position: 0,
      createdAt: cabinet.createdAt,
    }
    migrated.shelves.push(shelf)
    await adapter.put('shelves', plain(shelf))
  }

  for (const shelf of migrated.shelves) {
    if (shelf.wood === undefined) continue
    const wood = normalizeShelfWood(shelf.wood)
    if (wood !== shelf.wood) {
      shelf.wood = wood
      await adapter.put('shelves', plain(shelf))
    }
  }

  // Older versions called a cabinet "Моя полка"; migrate the untouched default
  // so existing libraries pick up the new terminology.
  for (const cabinet of migrated.cabinets) {
    if (cabinet.name === 'Моя полка') {
      cabinet.name = 'Мой шкаф'
      await adapter.put('cabinets', plain(cabinet))
    }
  }

  const cabinetIds = new Set(migrated.cabinets.map((cabinet) => cabinet.id))
  const orphans = migrated.shelves.filter((shelf) => !cabinetIds.has(shelf.cabinetId))
  for (const shelf of orphans) await adapter.del('shelves', shelf.id)
  if (orphans.length) {
    migrated.shelves = migrated.shelves.filter((shelf) => cabinetIds.has(shelf.cabinetId))
  }

  migrated.cabinets.sort((a, b) => a.position - b.position)
  const cabinetOrder = new Map(migrated.cabinets.map((cabinet, index) => [cabinet.id, index]))
  migrated.shelves.sort((a, b) => {
    const left = cabinetOrder.get(a.cabinetId) ?? Number.MAX_SAFE_INTEGER
    const right = cabinetOrder.get(b.cabinetId) ?? Number.MAX_SAFE_INTEGER
    return left - right || a.position - b.position
  })

  store.books = rawBooks
  store.cabinets = migrated.cabinets
  store.shelves = migrated.shelves
  store.items = migrated.items
  store.sessions = rawSessions
  store.quotes = rawQuotes

  const saved = savedSettings.find((r) => r.id === 'app')
  if (saved) {
    store.settings = {
      id: 'app',
      lang: saved.lang === 'en' ? 'en' : 'ru',
      detectModel: parseDetectModel(saved.detectModel),
      renderQuality: parseQuality(saved.renderQuality),
      coverQuality: parseQuality(saved.coverQuality),
      themeMode: parseThemeMode(saved.themeMode),
      accent: parseAccent(saved.accent),
      preset: parsePreset(saved.preset),
    }
  }
  store.books.sort((a, b) => a.createdAt - b.createdAt)
}

export async function initStore(injected?: RowStore): Promise<void> {
  if (store.ready) return
  const adapter = injected ?? (await openRowStore())
  db = adapter
  await readStore(adapter)
  if (store.cabinets.length === 0) await addCabinet('Мой шкаф')
  await reflowOverflowingShelves()
  store.activeCabinetId = store.cabinets[0]?.id ?? ''
  store.ready = true
  if (store.books.length === 0 && demoSeedEnabled()) await seedDemoLibrary()
}

/** `lota dev` starts Vite with VITE_DEMO_SEED=1 to fill an empty dev library. */
function demoSeedEnabled(): boolean {
  return import.meta.env.DEV && import.meta.env.VITE_DEMO_SEED === '1'
}

/** Replace the library with the 40-book dev demo set, keeping app settings. */
export async function fillDemoLibrary(): Promise<void> {
  await db?.clear()
  store.books = []
  store.cabinets = []
  store.shelves = []
  store.items = []
  store.sessions = []
  store.quotes = []
  store.activeCabinetId = ''
  store.activeBookId = null
  await seedDemoLibrary()
  store.activeCabinetId = store.cabinets[0]?.id ?? ''
  if (db) await save('settings', store.settings)
}

/** Fill the library with 40 demo books of varied physical sizes (dev only). */
export async function seedDemoLibrary(): Promise<void> {
  if (store.cabinets.length === 0) await addCabinet(DEMO_CABINETS[0].name)
  const shelfIds = new Map<DemoCabinetKey, string>()
  const [first, ...rest] = DEMO_CABINETS
  const base = store.cabinets[0]
  if (base.name !== first.name) await renameCabinet(base.id, first.name)
  const baseShelf = cabinetShelves(base.id)[0] ?? (await addShelf(base.id))
  if (!baseShelf) return
  shelfIds.set(first.key, baseShelf.id)
  for (const demo of rest) {
    const cabinet = await addCabinet(demo.name)
    const shelf = cabinetShelves(cabinet.id)[0] ?? (await addShelf(cabinet.id))
    if (!shelf) continue
    shelfIds.set(demo.key, shelf.id)
  }
  for (const demo of DEMO_BOOKS) {
    const { cabinet: demoCabinet, progress, rating, notes, quote, minutes, ...input } = demo
    const book = await addBook(
      { ...input, size: normalizeBookSize(input.size) },
      shelfIds.get(demoCabinet) ?? baseShelf.id,
    )
    if (!book) continue
    const currentPage = progress > 0 ? Math.round(book.pages ? book.pages * progress : 0) : 0
    if (rating !== undefined || notes !== undefined || currentPage > 0) {
      await updateBook(book.id, {
        rating,
        notes,
        currentPage: currentPage > 0 ? currentPage : undefined,
      })
    }
    if (quote) await addQuote(book.id, quote.text, quote.page)
    if (minutes) await logSession(book.id, minutes, currentPage)
  }
}

/** Test hook: drop in-memory state and the storage handle so initStore can run again. */
export function resetStoreForTests(): void {
  db = null
  store.ready = false
  store.view = 'library'
  store.query = ''
  store.activeCabinetId = ''
  store.activeBookId = null
  store.photoEdit = null
  store.books = []
  store.cabinets = []
  store.shelves = []
  store.items = []
  store.sessions = []
  store.quotes = []
  store.settings = defaultSettings()
  store.toast = null
}

export async function setLang(lang: 'ru' | 'en'): Promise<void> {
  store.settings.lang = lang
  await save('settings', store.settings)
}

export async function setDetectModel(detectModel: DetectModel): Promise<void> {
  store.settings.detectModel = detectModel
  await save('settings', store.settings)
}

export async function setRenderQuality(renderQuality: Quality): Promise<void> {
  store.settings.renderQuality = parseQuality(renderQuality)
  await save('settings', store.settings)
}

export async function setCoverQuality(coverQuality: Quality): Promise<void> {
  store.settings.coverQuality = parseQuality(coverQuality)
  await save('settings', store.settings)
}

export async function setThemeMode(themeMode: ThemeMode): Promise<void> {
  store.settings.themeMode = parseThemeMode(themeMode)
  await save('settings', store.settings)
}

export async function setAccent(accent: AccentKey): Promise<void> {
  store.settings.accent = parseAccent(accent)
  await save('settings', store.settings)
}

export async function setPreset(preset: PresetKey): Promise<void> {
  store.settings.preset = parsePreset(preset)
  await save('settings', store.settings)
}

// --- lookups ---------------------------------------------------------------

export function bookById(id: string): Book | undefined {
  return store.books.find((b) => b.id === id)
}

export function cabinetById(id: string): Cabinet | undefined {
  return store.cabinets.find((c) => c.id === id)
}

export function shelfById(id: string): Shelf | undefined {
  return store.shelves.find((s) => s.id === id)
}

/** Shelves inside a cabinet ordered from top to bottom. */
export function cabinetShelves(cabinetId: string): Shelf[] {
  return store.shelves
    .filter((shelf) => shelf.cabinetId === cabinetId)
    .sort((a, b) => a.position - b.position)
}

export function shelfBookIds(shelfId: string): string[] {
  return store.items
    .filter((i) => i.shelfId === shelfId)
    .sort((a, b) => a.position - b.position)
    .map((i) => i.bookId)
}

export function shelfBooks(shelfId: string): Book[] {
  return shelfBookIds(shelfId)
    .map(bookById)
    .filter((b): b is Book => b !== undefined)
}

/** Every book placed on any shelf of the given cabinet. */
export function cabinetBooks(cabinetId: string): Book[] {
  return cabinetShelves(cabinetId).flatMap((shelf) => shelfBooks(shelf.id))
}

export function cabinetBookIds(cabinetId: string): string[] {
  return cabinetShelves(cabinetId).flatMap((shelf) => shelfBookIds(shelf.id))
}

function currentShelfViewport(): number {
  let viewport = 0
  if (typeof document !== 'undefined') viewport = document.documentElement?.clientWidth ?? 0
  if (!(viewport > 0) && typeof window !== 'undefined') viewport = window.innerWidth || 0
  if (!(viewport > 0)) viewport = 360
  return viewport
}

function currentShelfFitWidth(): number {
  return shelfFitWidth(shelfColumnWidth(currentShelfViewport()))
}

function currentShelfScale(): number {
  return shelfScale(currentShelfViewport())
}

/**
 * Re-split any shelf whose spines no longer fit `fit` into additional shelves
 * inside the same cabinet, so books never get clipped or spill into another
 * cabinet. Runs on load/import, after removing a cabinet and when the viewport
 * narrows.
 */
export async function reflowOverflowingShelves(): Promise<void> {
  if (store.cabinets.length === 0) return
  const fit = currentShelfFitWidth()
  const scale = currentShelfScale()
  const orderedCabinets = [...store.cabinets].sort((a, b) => a.position - b.position)

  for (const cabinet of orderedCabinets) {
    const ordered = cabinetShelves(cabinet.id).map((shelf) => shelf.id)
    let changed = false

    for (let index = 0; index < ordered.length; index += 1) {
      const shelf = shelfById(ordered[index])
      if (!shelf) continue
      const books = shelfBooks(shelf.id)
      const rows = shelfRows(books, fit, scale)
      if (rows.length <= 1) continue

      let anchor = shelf.id
      for (let rowIndex = 1; rowIndex < rows.length; rowIndex += 1) {
        const row = rows[rowIndex]
        const continuation: Shelf = {
          id: uid('sh'),
          cabinetId: cabinet.id,
          position: 0,
          wood: shelf.wood,
          createdAt: Date.now(),
        }
        store.shelves.push(continuation)
        const at = ordered.indexOf(anchor)
        ordered.splice(at + 1, 0, continuation.id)
        anchor = continuation.id
        await save('shelves', continuation)
        for (const book of row) {
          const item = store.items.find((entry) => entry.bookId === book.id)
          if (!item) continue
          item.shelfId = continuation.id
          await save('items', item)
        }
        await applyOrder(
          continuation.id,
          row.map((book) => book.id),
        )
        changed = true
      }
      await renumberShelf(shelf.id)
    }

    if (!changed) continue
    for (let position = 0; position < ordered.length; position += 1) {
      const shelf = shelfById(ordered[position])
      if (shelf && shelf.position !== position) {
        shelf.position = position
        await save('shelves', shelf)
      }
    }
  }
}

/** Whether a book still fits on the shelf without crossing its right edge. */
export function canPlaceBookOnShelf(
  shelfId: string,
  candidate: Pick<Book, 'pages' | 'size'>,
  excludeBookId?: string,
): boolean {
  if (!shelfById(shelfId)) return false
  const books = shelfBooks(shelfId).filter((book) => book.id !== excludeBookId)
  return shelfHasRoom(books, candidate, currentShelfFitWidth(), currentShelfScale())
}

/** First shelf in a cabinet with room, or a fresh shelf appended to it. */
async function shelfWithRoom(
  cabinetId: string,
  candidate: Pick<Book, 'pages' | 'size'>,
  excludeBookId?: string,
): Promise<Shelf | null> {
  if (!cabinetById(cabinetId)) return null
  const fit = currentShelfFitWidth()
  const scale = currentShelfScale()
  const existing = cabinetShelves(cabinetId).find((shelf) =>
    shelfHasRoom(
      shelfBooks(shelf.id).filter((book) => book.id !== excludeBookId),
      candidate,
      fit,
      scale,
    ),
  )
  if (existing) return existing
  return addShelf(cabinetId)
}

export const activeCabinet = computed(() => cabinetById(store.activeCabinetId))
export const activeCabinetShelves = computed(() => cabinetShelves(store.activeCabinetId))
export const activeBook = computed(() =>
  store.activeBookId ? bookById(store.activeBookId) : undefined,
)

export const searchResults = computed(() => {
  const q = store.query.trim().toLowerCase()
  if (!q) return []
  return store.books.filter(
    (b) => b.title.toLowerCase().includes(q) || (b.author ?? '').toLowerCase().includes(q),
  )
})

export const stats = computed(() => {
  const byStatus: Record<BookStatus, number> = { want: 0, reading: 0, finished: 0 }
  let pagesRead = 0
  for (const b of store.books) {
    byStatus[b.status]++
    pagesRead += Math.min(b.currentPage ?? 0, b.pages ?? Number.MAX_SAFE_INTEGER)
  }
  const sessionMs = store.sessions.reduce((sum, s) => sum + Math.max(0, s.endedAt - s.startedAt), 0)
  const days = new Set(store.sessions.map((s) => new Date(s.startedAt).toDateString())).size
  return {
    total: store.books.length,
    byStatus,
    pagesRead,
    minutes: Math.round(sessionMs / 60000),
    days,
  }
})

// --- cabinets --------------------------------------------------------------

export async function addCabinet(name: string): Promise<Cabinet> {
  const cabinet: Cabinet = {
    id: uid('cb'),
    name: name.trim() || 'Шкаф',
    position: store.cabinets.length,
    createdAt: Date.now(),
  }
  store.cabinets.push(cabinet)
  await save('cabinets', cabinet)
  await addShelf(cabinet.id)
  if (!store.activeCabinetId) store.activeCabinetId = cabinet.id
  return cabinet
}

export async function setCabinetWallpaper(id: string, wallpaper?: string): Promise<void> {
  const cabinet = cabinetById(id)
  if (!cabinet) return
  cabinet.wallpaper = wallpaper
  await save('cabinets', cabinet)
}

export async function renameCabinet(id: string, name: string): Promise<void> {
  const cabinet = cabinetById(id)
  if (!cabinet || !name.trim()) return
  cabinet.name = name.trim()
  await save('cabinets', cabinet)
}

async function renumberCabinets(): Promise<void> {
  const changed: Cabinet[] = []
  store.cabinets
    .sort((a, b) => a.position - b.position)
    .forEach((cabinet, index) => {
      if (cabinet.position !== index) {
        cabinet.position = index
        changed.push(cabinet)
      }
    })
  await Promise.all(changed.map((cabinet) => save('cabinets', cabinet)))
}

export async function removeCabinet(id: string): Promise<void> {
  if (store.cabinets.length <= 1) return
  const fallback = store.cabinets.find((cabinet) => cabinet.id !== id)
  if (!fallback) return
  const shelves = store.shelves.filter((shelf) => shelf.cabinetId === id)
  const shelfIds = new Set(shelves.map((shelf) => shelf.id))
  for (const item of [...store.items].filter((entry) => shelfIds.has(entry.shelfId))) {
    // Removing a cabinet must never strand books: each moves into a fitting
    // shelf of the fallback cabinet (a new shelf is added when needed).
    await moveBookToCabinet(item.bookId, fallback.id)
  }
  store.shelves = store.shelves.filter((shelf) => shelf.cabinetId !== id)
  for (const shelf of shelves) await drop('shelves', shelf.id)
  store.cabinets = store.cabinets.filter((cabinet) => cabinet.id !== id)
  await drop('cabinets', id)
  await renumberCabinets()
  if (store.activeCabinetId === id) store.activeCabinetId = fallback.id
  await reflowOverflowingShelves()
}

// --- shelves ---------------------------------------------------------------

export async function addShelf(cabinetId: string, wood?: ShelfWood): Promise<Shelf | null> {
  if (!cabinetById(cabinetId)) return null
  const shelves = cabinetShelves(cabinetId)
  const inherited = wood ?? shelves.at(-1)?.wood
  const shelf: Shelf = {
    id: uid('sh'),
    cabinetId,
    position: shelves.length,
    createdAt: Date.now(),
  }
  if (inherited !== undefined) shelf.wood = normalizeShelfWood(inherited)
  store.shelves.push(shelf)
  await save('shelves', shelf)
  return shelf
}

export async function setShelfWood(id: string, wood: ShelfWood): Promise<void> {
  const shelf = shelfById(id)
  if (!shelf) return
  shelf.wood = normalizeShelfWood(wood)
  await save('shelves', shelf)
}

// --- books -----------------------------------------------------------------

export async function addBook(input: BookInput, shelfId?: string): Promise<Book | null> {
  const size = normalizeBookSize(input.size)
  let target: Shelf | null = null
  if (shelfId) {
    const shelf = shelfById(shelfId)
    if (shelf) {
      if (!canPlaceBookOnShelf(shelfId, { pages: input.pages, size })) {
        toast(i18n.global.t('shelf.full'))
        return null
      }
      target = shelf
    }
  }
  if (!target) target = await shelfWithRoom(store.activeCabinetId, { pages: input.pages, size })
  if (!target) return null

  const now = Date.now()
  const book: Book = {
    id: uid('bk'),
    title: input.title.trim() || 'Без названия',
    isbn13: input.isbn13,
    author: input.author?.trim() || undefined,
    publisher: input.publisher?.trim() || undefined,
    year: input.year,
    pages: input.pages,
    size,
    cover: input.cover,
    coverTexture: input.coverTexture ? resolveCoverTexture(input.coverTexture) : undefined,
    pageColor: input.pageColor ? resolvePageColor(input.pageColor) : undefined,
    coverBack: input.coverBack,
    spine: input.spine,
    status: input.status ?? 'want',
    createdAt: now,
    updatedAt: now,
  }
  store.books.push(book)
  await save('books', book)

  const item: ShelfItem = {
    id: book.id,
    shelfId: target.id,
    bookId: book.id,
    position: shelfBookIds(target.id).length,
  }
  store.items.push(item)
  await save('items', item)
  return book
}

export async function updateBook(id: string, patch: Partial<Book>): Promise<void> {
  const book = bookById(id)
  if (!book) return
  Object.assign(book, patch, { updatedAt: Date.now() })
  await save('books', book)
}

export async function setStatus(id: string, status: BookStatus): Promise<void> {
  const book = bookById(id)
  if (!book) return
  const patch: Partial<Book> = { status }
  if (status === 'finished' && book.pages) patch.currentPage = book.pages
  if (status === 'want') patch.currentPage = 0
  await updateBook(id, patch)
}

/** Pick the cover material of one specific book (paper / smooth / comic). */
export async function setCoverTexture(id: string, texture: CoverTexture): Promise<void> {
  const book = bookById(id)
  if (!book) return
  await updateBook(id, { coverTexture: resolveCoverTexture(texture) })
}

/** Pick the page-block color of one specific book (white / cream / aged / gray / black). */
export async function setPageColor(id: string, color: PageColor): Promise<void> {
  const book = bookById(id)
  if (!book) return
  await updateBook(id, { pageColor: resolvePageColor(color) })
}

export async function setProgress(id: string, page: number): Promise<void> {
  const book = bookById(id)
  if (!book) return
  const max = book.pages ?? 0
  const clamped = Math.max(0, max ? Math.min(page, max) : page)
  const status: BookStatus =
    max && clamped >= max
      ? 'finished'
      : clamped > 0
        ? 'reading'
        : book.status === 'finished'
          ? 'want'
          : book.status
  await updateBook(id, { currentPage: clamped, status })
}

export async function removeBook(id: string): Promise<void> {
  const book = bookById(id)
  if (!book) return
  store.books = store.books.filter((b) => b.id !== id)
  await drop('books', id)

  const item = store.items.find((i) => i.bookId === id)
  if (item) {
    store.items = store.items.filter((i) => i.bookId !== id)
    await drop('items', item.id)
    await renumberShelf(item.shelfId)
  }
  for (const quote of store.quotes.filter((q) => q.bookId === id)) {
    store.quotes = store.quotes.filter((q) => q.id !== quote.id)
    await drop('quotes', quote.id)
  }
  for (const session of store.sessions.filter((s) => s.bookId === id)) {
    store.sessions = store.sessions.filter((s) => s.id !== session.id)
    await drop('sessions', session.id)
  }
  if (store.activeBookId === id) store.activeBookId = null
}

// --- placement -------------------------------------------------------------

async function applyOrder(shelfId: string, orderedIds: string[]): Promise<void> {
  const items = store.items.filter((i) => i.shelfId === shelfId)
  const changed: ShelfItem[] = []
  orderedIds.forEach((bookId, index) => {
    const item = items.find((i) => i.bookId === bookId)
    if (item && item.position !== index) {
      item.position = index
      changed.push(item)
    }
  })
  await Promise.all(changed.map((item) => save('items', item)))
}

async function renumberShelf(shelfId: string): Promise<void> {
  await applyOrder(shelfId, shelfBookIds(shelfId))
}

/** Move a book to `shelfId` at `index` (or reorder inside the same shelf). */
export async function moveBook(
  bookId: string,
  shelfId: string,
  index = 0,
  options: { force?: boolean } = {},
): Promise<boolean> {
  const item = store.items.find((i) => i.bookId === bookId)
  if (!item || !shelfById(shelfId)) return false
  const from = item.shelfId
  if (from !== shelfId && !options.force) {
    const book = bookById(bookId)
    if (book && !canPlaceBookOnShelf(shelfId, book, bookId)) {
      toast(i18n.global.t('shelf.full'))
      return false
    }
  }
  const targetIds = shelfBookIds(shelfId).filter((id) => id !== bookId)
  targetIds.splice(clampIndex(index, targetIds.length), 0, bookId)
  // Mutate the reactive order immediately so the drop lands where the drag
  // preview left a gap, without waiting for persistence.
  if (from !== shelfId) item.shelfId = shelfId
  const ordering = applyOrder(shelfId, targetIds)
  if (from !== shelfId) await save('items', item)
  await ordering
  if (from !== shelfId) await renumberShelf(from)
  return true
}

/** Move a book to any shelf of `cabinetId`, adding a shelf when all are full. */
export async function moveBookToCabinet(bookId: string, cabinetId: string): Promise<boolean> {
  const cabinet = cabinetById(cabinetId)
  const item = store.items.find((i) => i.bookId === bookId)
  const book = bookById(bookId)
  if (!cabinet || !item || !book) return false
  const current = shelfById(item.shelfId)
  if (current?.cabinetId === cabinetId) return true
  const target = await shelfWithRoom(cabinetId, book, bookId)
  if (!target) return false
  return moveBook(bookId, target.id, shelfBookIds(target.id).length, { force: true })
}

// --- diary -----------------------------------------------------------------

export async function logSession(bookId: string, minutes: number, pages = 0): Promise<void> {
  if (!(minutes > 0)) return
  const endedAt = Date.now()
  const session: ReadingSession = {
    id: uid('rs'),
    bookId,
    startedAt: endedAt - Math.round(minutes * 60000),
    endedAt,
    pagesTo: pages || undefined,
  }
  store.sessions.push(session)
  await save('sessions', session)
}

export async function addQuote(bookId: string, text: string, page?: number): Promise<void> {
  const trimmed = text.trim()
  if (!trimmed) return
  const quote: Quote = {
    id: uid('qt'),
    bookId,
    page,
    text: trimmed,
    createdAt: Date.now(),
  }
  store.quotes.push(quote)
  await save('quotes', quote)
}

export async function removeQuote(id: string): Promise<void> {
  store.quotes = store.quotes.filter((q) => q.id !== id)
  await drop('quotes', id)
}

export function bookQuotes(bookId: string): Quote[] {
  return store.quotes.filter((q) => q.bookId === bookId).sort((a, b) => b.createdAt - a.createdAt)
}

// --- backup ----------------------------------------------------------------

export function exportData(): string {
  return JSON.stringify(
    {
      version: 2,
      exportedAt: Date.now(),
      books: store.books,
      cabinets: store.cabinets,
      shelves: store.shelves,
      items: store.items,
      sessions: store.sessions,
      quotes: store.quotes,
      settings: store.settings,
    },
    null,
    2,
  )
}

export async function importData(json: string): Promise<boolean> {
  try {
    const data = JSON.parse(json) as Partial<Record<Collection, unknown[]>>
    if (!Array.isArray(data.books)) return false
    if (!Array.isArray(data.cabinets) && !Array.isArray(data.shelves)) return false
    if (!db) return false
    await db.clear()
    for (const collection of COLLECTIONS) {
      const rows = data[collection]
      if (collection === 'settings') {
        if (rows && typeof rows === 'object' && !Array.isArray(rows)) {
          const row = rows as { id?: unknown }
          if (typeof row.id === 'string') await db.put('settings', row as { id: string })
        }
        continue
      }
      if (!Array.isArray(rows)) continue
      for (const row of rows as Array<{ id: string }>) {
        await db.put(collection, row)
      }
    }
    store.ready = false
    store.books = []
    store.cabinets = []
    store.shelves = []
    store.items = []
    store.sessions = []
    store.quotes = []
    store.settings = defaultSettings()
    await initStore(db)
    return true
  } catch (error) {
    console.error('bookshelf: import failed', error)
    return false
  }
}

export async function resetData(): Promise<void> {
  if (!db) return
  await db.clear()
  store.ready = false
  store.books = []
  store.cabinets = []
  store.shelves = []
  store.items = []
  store.sessions = []
  store.quotes = []
  store.settings = defaultSettings()
  await initStore(db)
}
