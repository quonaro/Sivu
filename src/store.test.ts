import { beforeEach, describe, expect, it, vi } from 'vitest'
import { i18n } from './i18n'
import type { RowStore } from './persistence'
import {
  addBook,
  addCabinet,
  addQuote,
  addShelf,
  bookQuotes,
  cabinetBookIds,
  cabinetBooks,
  cabinetShelves,
  canPlaceBookOnShelf,
  exportData,
  fillDemoLibrary,
  importData,
  initStore,
  logSession,
  moveBook,
  moveBookToCabinet,
  removeBook,
  removeCabinet,
  resetStoreForTests,
  seedDemoLibrary,
  setAccent,
  setCabinetWallpaper,
  setCoverQuality,
  setCoverTexture,
  setDetectModel,
  setPageColor,
  setLang,
  setPreset,
  setProgress,
  setRenderQuality,
  setShelfWood,
  setStatus,
  setThemeMode,
  shelfBookIds,
  shelfBooks,
  stats,
  store,
} from './store'

class MemoryRowStore implements RowStore {
  private data = new Map<string, Map<string, { id: string }>>()

  async all<T extends { id: string }>(collection: string): Promise<T[]> {
    return [...(this.data.get(collection)?.values() ?? [])] as T[]
  }

  async put<T extends { id: string }>(collection: string, row: T): Promise<void> {
    if (!this.data.has(collection)) this.data.set(collection, new Map())
    this.data.get(collection)?.set(row.id, JSON.parse(JSON.stringify(row)))
  }

  async del(collection: string, id: string): Promise<void> {
    this.data.get(collection)?.delete(id)
  }

  async clear(): Promise<void> {
    this.data.clear()
  }

  count(collection: string): number {
    return this.data.get(collection)?.size ?? 0
  }
}

let mem: MemoryRowStore

beforeEach(async () => {
  resetStoreForTests()
  mem = new MemoryRowStore()
  await initStore(mem)
})

function firstShelfId(cabinetId = store.activeCabinetId): string {
  const shelf = cabinetShelves(cabinetId)[0]
  if (!shelf) throw new Error('Expected a shelf')
  return shelf.id
}

async function addOrThrow(input: Parameters<typeof addBook>[0], shelfId?: string) {
  const pending = addBook(input, shelfId)
  const book = await pending
  if (!book) throw new Error('Expected the book to fit on the shelf')
  return book
}

function withViewportWidth(width: number): () => void {
  const own = Object.getOwnPropertyDescriptor(document.documentElement, 'clientWidth')
  Object.defineProperty(document.documentElement, 'clientWidth', {
    configurable: true,
    value: width,
  })
  return () => {
    if (own) Object.defineProperty(document.documentElement, 'clientWidth', own)
    else Reflect.deleteProperty(document.documentElement, 'clientWidth')
  }
}

describe('initStore', () => {
  it('creates a default cabinet with one shelf and becomes ready', () => {
    expect(store.ready).toBe(true)
    expect(store.cabinets).toHaveLength(1)
    expect(store.shelves).toHaveLength(1)
    expect(store.shelves[0].cabinetId).toBe(store.cabinets[0].id)
    expect(store.activeCabinetId).toBe(store.cabinets[0].id)
  })

  it('reloads persisted rows', async () => {
    await addOrThrow({ title: 'Идиот', author: 'Достоевский' })
    resetStoreForTests()
    await initStore(mem)
    expect(store.books.map((b) => b.title)).toEqual(['Идиот'])
    expect(store.items).toHaveLength(1)
  })

  it('defaults the detection model, quality tiers and appearance and loads an older settings row', async () => {
    expect(store.settings.detectModel).toBe('sivu')
    expect(store.settings.renderQuality).toBe('medium')
    expect(store.settings.coverQuality).toBe('medium')
    expect(store.settings.themeMode).toBe('light')
    expect(store.settings.accent).toBe('burgundy')
    expect(store.settings.preset).toBe('warm')
    resetStoreForTests()
    const old = new MemoryRowStore()
    await old.put('settings', { id: 'app', lang: 'en' })
    await initStore(old)
    expect(store.settings).toEqual({
      id: 'app',
      lang: 'en',
      detectModel: 'sivu',
      renderQuality: 'medium',
      coverQuality: 'medium',
      themeMode: 'light',
      accent: 'burgundy',
      preset: 'warm',
    })
  })

  it('persists the selected detection model', async () => {
    await setDetectModel('quality')
    expect(store.settings.detectModel).toBe('quality')
    await setDetectModel('balanced')
    expect(store.settings.detectModel).toBe('balanced')
    resetStoreForTests()
    await initStore(mem)
    expect(store.settings.detectModel).toBe('balanced')
  })

  it('persists graphics and cover quality tiers and ignores invalid values', async () => {
    await setRenderQuality('ultra')
    await setCoverQuality('low')
    expect(store.settings.renderQuality).toBe('ultra')
    expect(store.settings.coverQuality).toBe('low')
    resetStoreForTests()
    await initStore(mem)
    expect(store.settings.renderQuality).toBe('ultra')
    expect(store.settings.coverQuality).toBe('low')

    await setRenderQuality('impossible' as never)
    expect(store.settings.renderQuality).toBe('medium')
  })

  it('persists theme mode, preset and accent and ignores invalid values', async () => {
    await setThemeMode('dark')
    await setPreset('nord')
    await setAccent('emerald')
    expect(store.settings.themeMode).toBe('dark')
    expect(store.settings.preset).toBe('nord')
    expect(store.settings.accent).toBe('emerald')
    resetStoreForTests()
    await initStore(mem)
    expect(store.settings.themeMode).toBe('dark')
    expect(store.settings.preset).toBe('nord')
    expect(store.settings.accent).toBe('emerald')

    await setThemeMode('auto' as never)
    await setPreset('sepia' as never)
    await setAccent('wine' as never)
    expect(store.settings.themeMode).toBe('light')
    expect(store.settings.preset).toBe('warm')
    expect(store.settings.accent).toBe('burgundy')
  })
})

describe('demo seed', () => {
  it('fills the library with 40 sized books across four cabinets', async () => {
    await seedDemoLibrary()
    expect(store.books).toHaveLength(40)
    expect(store.cabinets.map((cabinet) => cabinet.name)).toEqual([
      'Классика',
      'Фантастика',
      'Фэнтези и приключения',
      'Нон-фикшн',
    ])
    expect(store.books.every((book) => book.size && book.cover && book.pages)).toBe(true)
    expect(store.quotes.length).toBeGreaterThan(0)
    expect(store.sessions.length).toBeGreaterThan(0)
    expect(stats.value.total).toBe(40)
    expect(stats.value.byStatus.finished).toBeGreaterThan(0)
    expect(stats.value.byStatus.reading).toBeGreaterThan(0)
    expect(stats.value.byStatus.want).toBeGreaterThan(0)

    resetStoreForTests()
    await initStore(mem)
    expect(store.books).toHaveLength(40)
    expect(store.books[0].size).toEqual({ width: 133, height: 150, thickness: 36 })
  })

  it('replaces the library with demo data and keeps app settings', async () => {
    await addOrThrow({ title: 'Моя книга' })
    await setLang('en')
    await setRenderQuality('high')

    await fillDemoLibrary()
    expect(store.books).toHaveLength(40)
    expect(store.books.some((book) => book.title === 'Моя книга')).toBe(false)
    expect(store.cabinets).toHaveLength(4)
    expect(store.settings.lang).toBe('en')
    expect(store.settings.renderQuality).toBe('high')

    await fillDemoLibrary()
    expect(store.books).toHaveLength(40)

    resetStoreForTests()
    await initStore(mem)
    expect(store.books).toHaveLength(40)
    expect(store.settings.lang).toBe('en')
    expect(store.settings.renderQuality).toBe('high')
  })

  it('runs automatically for an empty library only when VITE_DEMO_SEED=1', async () => {
    resetStoreForTests()
    const plain = new MemoryRowStore()
    await initStore(plain)
    expect(store.books).toHaveLength(0)

    resetStoreForTests()
    vi.stubEnv('VITE_DEMO_SEED', '1')
    try {
      const seeded = new MemoryRowStore()
      await initStore(seeded)
      expect(store.books).toHaveLength(40)
    } finally {
      vi.unstubAllEnvs()
    }
  })
})

describe('cabinets and shelves', () => {
  it('adds cabinets in order, each with its own first shelf', async () => {
    const cabinet = await addCabinet('Фантастика')
    expect(store.cabinets.map((c) => c.name)).toEqual(['Мой шкаф', 'Фантастика'])
    expect(cabinetShelves(cabinet.id)).toHaveLength(1)
    expect(cabinetShelves(store.cabinets[0].id)).toHaveLength(1)
  })

  it('adds extra shelves inside one cabinet and inherits its wood finish', async () => {
    const first = store.shelves[0]
    await setShelfWood(first.id, 'walnut')
    const shelf = await addShelf(store.activeCabinetId)
    expect(shelf).not.toBeNull()
    expect(shelf?.wood).toBe('walnut')
    expect(cabinetShelves(store.activeCabinetId)).toHaveLength(2)
    expect(store.cabinets).toHaveLength(1)
  })

  it('persists a per-shelf wood finish and falls back to oak for invalid values', async () => {
    const shelf = store.shelves[0]
    await setShelfWood(shelf.id, 'walnut')
    expect(shelf.wood).toBe('walnut')

    resetStoreForTests()
    await initStore(mem)
    expect(store.shelves[0].wood).toBe('walnut')

    await setShelfWood(store.shelves[0].id, 'marble' as never)
    expect(store.shelves[0].wood).toBe('oak')
  })

  it('persists cabinet wallpapers separately from shelves', async () => {
    const cabinet = store.cabinets[0]
    await setCabinetWallpaper(cabinet.id, 'garden')
    resetStoreForTests()
    await initStore(mem)
    expect(store.cabinets[0].wallpaper).toBe('garden')
    expect('wallpaper' in store.shelves[0]).toBe(false)
  })

  it('migrates legacy cabinet rows into a cabinet plus its shelf', async () => {
    resetStoreForTests()
    const legacy = new MemoryRowStore()
    await legacy.put('shelves', {
      id: 'sh_old',
      name: 'Моя полка',
      position: 0,
      wood: 'walnut',
      wallpaper: 'garden',
      createdAt: 1,
    })
    await legacy.put('books', {
      id: 'bk_1',
      title: 'Книга',
      status: 'want',
      createdAt: 2,
      updatedAt: 2,
    })
    await legacy.put('items', { id: 'bk_1', shelfId: 'sh_old', bookId: 'bk_1', position: 0 })
    await initStore(legacy)

    expect(store.cabinets.map((c) => c.name)).toEqual(['Мой шкаф'])
    expect(store.cabinets[0].id).toBe('sh_old')
    expect(store.cabinets[0].wallpaper).toBe('garden')
    expect(store.shelves).toHaveLength(1)
    expect(store.shelves[0].cabinetId).toBe('sh_old')
    expect(store.shelves[0].wood).toBe('walnut')
    expect(store.items[0].shelfId).toBe(store.shelves[0].id)
    expect(cabinetBooks('sh_old').map((b) => b.title)).toEqual(['Книга'])

    const persistedCabinets = await legacy.all<{ id: string; name: string }>('cabinets')
    expect(persistedCabinets[0]?.name).toBe('Мой шкаф')
    const persistedShelves = await legacy.all<{ id: string; cabinetId?: string; name?: string }>(
      'shelves',
    )
    expect(persistedShelves).toHaveLength(1)
    expect(persistedShelves[0]?.cabinetId).toBe('sh_old')
    expect(persistedShelves[0]?.name).toBeUndefined()
  })
})

describe('books', () => {
  it('adds a book to the active cabinet shelf with the next position', async () => {
    const a = await addOrThrow({ title: 'Идиот' })
    const b = await addOrThrow({ title: 'Обломов' })
    const shelfId = firstShelfId()
    expect(shelfBookIds(shelfId)).toEqual([a.id, b.id])
    expect(shelfBooks(shelfId).map((x) => x.title)).toEqual(['Идиот', 'Обломов'])
    expect(cabinetBookIds(store.activeCabinetId)).toEqual([a.id, b.id])
    expect(mem.count('books')).toBe(2)
    expect(mem.count('items')).toBe(2)
  })

  it('falls back to a default title', async () => {
    const book = await addOrThrow({ title: '   ' })
    expect(book.title).toBe('Без названия')
  })

  it('keeps front, back and spine photos on the book row', async () => {
    const book = await addOrThrow({
      title: 'Идиот',
      spine: 'data:spine',
      cover: 'data:front',
      coverBack: 'data:back',
    })
    expect(book.coverBack).toBe('data:back')
    resetStoreForTests()
    await initStore(mem)
    expect(store.books[0].coverBack).toBe('data:back')
  })

  it('keeps normalized physical dimensions on the book row', async () => {
    const book = await addOrThrow({
      title: 'Идиот',
      size: { width: 200, height: 200, thickness: 40 },
    })
    expect(book.size).toEqual({ width: 200, height: 200, thickness: 40 })
    resetStoreForTests()
    await initStore(mem)
    expect(store.books[0].size).toEqual({ width: 200, height: 200, thickness: 40 })
  })

  it('moves a book between cabinets and renumbers both shelves', async () => {
    const a = await addOrThrow({ title: 'A' })
    const b = await addOrThrow({ title: 'B' })
    const c = await addOrThrow({ title: 'C' })
    const other = await addCabinet('Другая')
    const otherShelf = firstShelfId(other.id)

    await moveBook(b.id, otherShelf)
    expect(shelfBookIds(firstShelfId())).toEqual([a.id, c.id])
    expect(shelfBookIds(otherShelf)).toEqual([b.id])
    expect(cabinetBookIds(other.id)).toEqual([b.id])
    const positions = store.items.filter((i) => i.shelfId === firstShelfId()).map((i) => i.position)
    expect(positions.sort()).toEqual([0, 1])
  })

  it('moves a book to another cabinet through its shelves, adding one when full', async () => {
    const restore = withViewportWidth(240)
    try {
      const thick = { width: 140, height: 200, thickness: 40 }
      const source = await addCabinet('Источник')
      const sourceShelf = firstShelfId(source.id)
      const book = await addOrThrow({ title: 'Книга', size: thick }, sourceShelf)
      const target = await addCabinet('Цель')
      for (let i = 0; i < 4; i++) {
        await addOrThrow({ title: `Толстая ${i}`, size: thick }, firstShelfId(target.id))
      }

      expect(await moveBookToCabinet(book.id, target.id)).toBe(true)
      expect(cabinetBookIds(target.id)).toContain(book.id)
      expect(cabinetShelves(target.id)).toHaveLength(2)
    } finally {
      restore()
    }
  })

  it('reorders inside one shelf', async () => {
    const a = await addOrThrow({ title: 'A' })
    const b = await addOrThrow({ title: 'B' })
    const c = await addOrThrow({ title: 'C' })
    const shelfId = firstShelfId()
    await moveBook(c.id, shelfId, 0)
    expect(shelfBookIds(shelfId)).toEqual([c.id, a.id, b.id])
  })

  it('sets status and progress consistently', async () => {
    const book = await addOrThrow({ title: 'Книга', pages: 300 })
    await setProgress(book.id, 120)
    expect(store.books[0].status).toBe('reading')
    expect(store.books[0].currentPage).toBe(120)
    await setProgress(book.id, 500)
    expect(store.books[0].currentPage).toBe(300)
    expect(store.books[0].status).toBe('finished')
    await setStatus(book.id, 'want')
    expect(store.books[0].currentPage).toBe(0)
  })

  it('removes a book with its shelf item, quotes and sessions', async () => {
    const book = await addOrThrow({ title: 'Книга' })
    await addQuote(book.id, 'Цитата', 12)
    await logSession(book.id, 30, 20)
    await removeBook(book.id)
    expect(store.books).toHaveLength(0)
    expect(store.items).toHaveLength(0)
    expect(store.quotes).toHaveLength(0)
    expect(store.sessions).toHaveLength(0)
    expect(mem.count('books')).toBe(0)
    expect(mem.count('items')).toBe(0)
  })
})

describe('shelf capacity', () => {
  const thick = { width: 140, height: 200, thickness: 40 }

  it('blocks adding a book to an explicitly chosen shelf once its spines reach the width', async () => {
    const restore = withViewportWidth(240)
    try {
      // 240px viewport leaves 171px for spines; each 40 mm book spine is 36px wide.
      const shelfId = firstShelfId()
      for (let i = 0; i < 4; i++) {
        await addOrThrow({ title: `Книга ${i}`, size: thick }, shelfId)
      }
      expect(canPlaceBookOnShelf(shelfId, { size: thick })).toBe(false)

      const blocked = await addBook({ title: 'Пятая', size: thick }, shelfId)
      expect(blocked).toBeNull()
      expect(store.books).toHaveLength(4)
      expect(store.items).toHaveLength(4)
      expect(store.toast).toBe(i18n.global.t('shelf.full'))
    } finally {
      restore()
    }
  })

  it('uses the wide cabinet column and book scale for capacity', async () => {
    const restore = withViewportWidth(1400)
    try {
      // 1400px grid: two 676px columns, 607px fit width, books scaled 1.15x.
      // A 40 mm book spine is 41.4px on screen, so 14 fit (579.6px) and 15 do not.
      const shelfId = firstShelfId()
      for (let i = 0; i < 14; i++) {
        await addOrThrow({ title: `Книга ${i}`, size: thick }, shelfId)
      }
      expect(canPlaceBookOnShelf(shelfId, { size: thick })).toBe(false)
    } finally {
      restore()
    }
  })

  it('adds a new shelf inside the same cabinet when the active one is full', async () => {
    const restore = withViewportWidth(240)
    try {
      const cabinetId = store.activeCabinetId
      const shelfId = firstShelfId(cabinetId)
      for (let i = 0; i < 4; i++) {
        await addOrThrow({ title: `Книга ${i}`, size: thick }, shelfId)
      }
      const next = await addBook({ title: 'Пятая', size: thick })
      expect(next).not.toBeNull()
      expect(store.cabinets).toHaveLength(1)
      expect(cabinetShelves(cabinetId)).toHaveLength(2)
      expect(cabinetBooks(cabinetId)).toHaveLength(5)
      expect(shelfBookIds(cabinetShelves(cabinetId)[1].id)).toEqual([next?.id])
    } finally {
      restore()
    }
  })

  it('blocks moving onto a full shelf but still reorders the full shelf and allows moving out', async () => {
    const restore = withViewportWidth(240)
    try {
      const shelfId = firstShelfId()
      const books = []
      for (let i = 0; i < 4; i++) {
        books.push(await addOrThrow({ title: `Книга ${i}`, size: thick }, shelfId))
      }
      const other = await addCabinet('Другая')
      const otherShelf = firstShelfId(other.id)
      const otherBook = await addOrThrow({ title: 'Другая книга', size: thick }, otherShelf)

      expect(await moveBook(otherBook.id, shelfId)).toBe(false)
      expect(shelfBookIds(otherShelf)).toEqual([otherBook.id])
      expect(store.toast).toBe(i18n.global.t('shelf.full'))

      expect(await moveBook(books[1].id, shelfId, 0)).toBe(true)
      expect(shelfBookIds(shelfId)[0]).toBe(books[1].id)

      expect(await moveBook(books[0].id, otherShelf)).toBe(true)
      expect(shelfBookIds(otherShelf)).toEqual([books[0].id, otherBook.id])
    } finally {
      restore()
    }
  })

  it('moves books from a removed cabinet into extra shelves of the fallback cabinet', async () => {
    const restore = withViewportWidth(240)
    try {
      const cabinetId = store.activeCabinetId
      const shelfId = firstShelfId(cabinetId)
      for (let i = 0; i < 4; i++) {
        await addOrThrow({ title: `Книга ${i}`, size: thick }, shelfId)
      }
      const other = await addCabinet('Удаляемый')
      const moved = await addOrThrow({ title: 'Переезжает', size: thick }, firstShelfId(other.id))

      await removeCabinet(other.id)

      expect(store.cabinets.map((cabinet) => cabinet.name)).toEqual(['Мой шкаф'])
      expect(cabinetShelves(cabinetId)).toHaveLength(2)
      expect(cabinetBookIds(cabinetId)).toHaveLength(5)
      expect(cabinetBookIds(cabinetId)).toContain(moved.id)
      expect(shelfBookIds(cabinetShelves(cabinetId)[0].id)).toHaveLength(4)
      expect(shelfBookIds(cabinetShelves(cabinetId)[1].id)).toEqual([moved.id])
    } finally {
      restore()
    }
  })

  it('splits a legacy overfull row into extra shelves inside one cabinet on load', async () => {
    resetStoreForTests()
    const legacy = new MemoryRowStore()
    await legacy.put('shelves', {
      id: 'sh-1',
      name: 'Классика',
      position: 0,
      wood: 'walnut',
      createdAt: 1,
    })
    for (let i = 0; i < 8; i++) {
      await legacy.put('books', {
        id: `bk-${i}`,
        title: `Книга ${i}`,
        status: 'want',
        size: thick,
        createdAt: i + 1,
        updatedAt: i + 1,
      })
      await legacy.put('items', {
        id: `bk-${i}`,
        shelfId: 'sh-1',
        bookId: `bk-${i}`,
        position: i,
      })
    }
    const restore = withViewportWidth(240)
    try {
      await initStore(legacy)

      expect(store.cabinets).toHaveLength(1)
      expect(store.cabinets[0].name).toBe('Классика')
      expect(cabinetShelves('sh-1')).toHaveLength(2)
      const shelves = cabinetShelves('sh-1')
      expect(shelves.map((shelf) => shelf.position)).toEqual([0, 1])
      expect(shelves.every((shelf) => shelf.wood === 'walnut')).toBe(true)
      expect(shelfBookIds(shelves[0].id)).toEqual(Array.from({ length: 4 }, (_, i) => `bk-${i}`))
      expect(shelfBookIds(shelves[1].id)).toEqual(['bk-4', 'bk-5', 'bk-6', 'bk-7'])
      expect(legacy.count('cabinets')).toBe(1)
      expect(legacy.count('shelves')).toBe(2)
      expect(legacy.count('items')).toBe(8)
    } finally {
      restore()
    }
  })
})

describe('book material', () => {
  it('stores a cover material per book and persists it', async () => {
    const first = await addOrThrow({ title: 'Первая' })
    const second = await addOrThrow({ title: 'Вторая', coverTexture: 'comic' })
    expect(first.coverTexture).toBeUndefined()
    expect(second.coverTexture).toBe('comic')

    await setCoverTexture(first.id, 'smooth')
    expect(first.coverTexture).toBe('smooth')
    expect(second.coverTexture).toBe('comic')

    resetStoreForTests()
    await initStore(mem)
    expect(store.books.find((book) => book.id === first.id)?.coverTexture).toBe('smooth')
    expect(store.books.find((book) => book.id === second.id)?.coverTexture).toBe('comic')
  })

  it('ignores an unknown book and falls back to paper for invalid values', async () => {
    const book = await addOrThrow({ title: 'Книга' })
    await expect(setCoverTexture('missing', 'comic')).resolves.toBeUndefined()
    await setCoverTexture(book.id, 'leather' as never)
    expect(book.coverTexture).toBe('paper')
  })
})

describe('book page color', () => {
  it('stores a page color per book and persists it', async () => {
    const first = await addOrThrow({ title: 'Первая' })
    const second = await addOrThrow({ title: 'Вторая', pageColor: 'aged' })
    expect(first.pageColor).toBeUndefined()
    expect(second.pageColor).toBe('aged')

    await setPageColor(first.id, 'black')
    expect(first.pageColor).toBe('black')
    expect(second.pageColor).toBe('aged')

    resetStoreForTests()
    await initStore(mem)
    expect(store.books.find((book) => book.id === first.id)?.pageColor).toBe('black')
    expect(store.books.find((book) => book.id === second.id)?.pageColor).toBe('aged')
  })

  it('stores a normalized custom color and falls back to cream for invalid values', async () => {
    const book = await addOrThrow({ title: 'Книга' })
    await setPageColor(book.id, '#3B82F6')
    expect(book.pageColor).toBe('#3b82f6')
    await setPageColor(book.id, '#abc')
    expect(book.pageColor).toBe('#aabbcc')
    await expect(setPageColor('missing', 'gray')).resolves.toBeUndefined()
    await setPageColor(book.id, 'leather' as never)
    expect(book.pageColor).toBe('cream')
  })
})

describe('backup', () => {
  it('exports cabinets and shelves separately and restores them', async () => {
    const book = await addOrThrow({ title: 'Книга' })
    const cabinet = await addCabinet('Второй')
    await setCabinetWallpaper(cabinet.id, 'garden')
    await addBook({ title: 'Вторая книга' }, firstShelfId(cabinet.id))
    const json = JSON.parse(exportData()) as Record<string, unknown>
    expect(json.version).toBe(2)
    expect(Array.isArray(json.cabinets)).toBe(true)
    expect(Array.isArray(json.shelves)).toBe(true)

    await resetStoreForTests()
    await initStore(new MemoryRowStore())
    expect(await importData(JSON.stringify(json))).toBe(true)
    expect(store.books.map((b) => b.title)).toEqual(['Книга', 'Вторая книга'])
    expect(store.cabinets).toHaveLength(2)
    expect(store.cabinets[1].wallpaper).toBe('garden')
    expect(cabinetBooks(cabinet.id).map((b) => b.title)).toEqual(['Вторая книга'])
    expect(store.items.find((i) => i.bookId === book.id)?.shelfId).toBe(
      firstShelfId(store.cabinets[0].id),
    )
  })

  it('imports a legacy v1 backup by converting its shelves into cabinets', async () => {
    const legacy = {
      version: 1,
      books: [
        {
          id: 'bk-1',
          title: 'Старая книга',
          status: 'want',
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      shelves: [
        {
          id: 'sh-1',
          name: 'Старый шкаф',
          position: 0,
          wallpaper: 'garden',
          wood: 'walnut',
          createdAt: 1,
        },
      ],
      items: [{ id: 'bk-1', shelfId: 'sh-1', bookId: 'bk-1', position: 0 }],
    }
    expect(await importData(JSON.stringify(legacy))).toBe(true)
    expect(store.cabinets).toHaveLength(1)
    expect(store.cabinets[0].name).toBe('Старый шкаф')
    expect(store.cabinets[0].wallpaper).toBe('garden')
    expect(store.shelves).toHaveLength(1)
    expect(store.shelves[0].cabinetId).toBe('sh-1')
    expect(store.shelves[0].wood).toBe('walnut')
    expect(cabinetBooks('sh-1').map((b) => b.title)).toEqual(['Старая книга'])
  })
})

describe('diary', () => {
  it('keeps quotes per book, newest first', async () => {
    const book = await addOrThrow({ title: 'Книга' })
    await addQuote(book.id, 'Первая')
    await new Promise((r) => setTimeout(r, 2))
    await addQuote(book.id, 'Вторая', 5)
    expect(bookQuotes(book.id).map((q) => q.text)).toEqual(['Вторая', 'Первая'])
  })

  it('aggregates stats', async () => {
    const a = await addOrThrow({ title: 'A', pages: 100 })
    await addOrThrow({ title: 'B' })
    await setProgress(a.id, 40)
    await logSession(a.id, 20, 10)
    expect(stats.value.total).toBe(2)
    expect(stats.value.byStatus.reading).toBe(1)
    expect(stats.value.pagesRead).toBe(40)
    expect(stats.value.minutes).toBe(20)
    expect(stats.value.days).toBe(1)
  })
})
