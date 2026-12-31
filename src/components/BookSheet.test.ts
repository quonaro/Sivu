import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '../i18n'
import type { RowStore } from '../persistence'
import {
  addBook,
  addCabinet,
  cabinetBooks,
  cabinetShelves,
  initStore,
  resetStoreForTests,
  setCoverTexture,
  setProgress,
  shelfBookIds,
  store,
} from '../store'
import BookSheet from './BookSheet.vue'

const photoMocks = vi.hoisted(() => ({
  enhanceBookPhotos: vi.fn(),
}))

vi.mock('../bookPhotos', () => ({ enhanceBookPhotos: photoMocks.enhanceBookPhotos }))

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
}

const THICK = { width: 140, height: 200, thickness: 40 }

async function addOrThrow(input: Parameters<typeof addBook>[0], shelfId?: string) {
  const book = await addBook(input, shelfId)
  if (!book) throw new Error('Expected the book to fit on the shelf')
  return book
}

let shell: ReturnType<typeof mount> | null = null
let restoreWidth: (() => void) | null = null

beforeEach(async () => {
  resetStoreForTests()
  await initStore(new MemoryRowStore())
  document.body.innerHTML = ''
})

afterEach(() => {
  shell?.unmount()
  shell = null
  restoreWidth?.()
  restoreWidth = null
  document.body.innerHTML = ''
  resetStoreForTests()
})

describe('BookSheet cabinet picker', () => {
  it('moves the book into the chosen cabinet, adding a shelf when its shelves are full', async () => {
    const own = Object.getOwnPropertyDescriptor(document.documentElement, 'clientWidth')
    Object.defineProperty(document.documentElement, 'clientWidth', {
      configurable: true,
      value: 240,
    })
    restoreWidth = () => {
      if (own) Object.defineProperty(document.documentElement, 'clientWidth', own)
      else Reflect.deleteProperty(document.documentElement, 'clientWidth')
    }

    const full = await addCabinet('Полный')
    const fullShelf = cabinetShelves(full.id)[0]
    if (!fullShelf) throw new Error('Expected a full shelf')
    for (let i = 0; i < 4; i++) {
      await addOrThrow({ title: `Толстая ${i}`, size: THICK }, fullShelf.id)
    }
    const other = await addCabinet('Другая')
    const otherShelf = cabinetShelves(other.id)[0]
    if (!otherShelf) throw new Error('Expected another shelf')
    const book = await addOrThrow({ title: 'Книга', size: THICK }, otherShelf.id)
    store.activeBookId = book.id

    shell = mount(BookSheet, {
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    await flushPromises()

    expect(document.body.querySelector('.sheet__grid select')).toBeNull()
    const button = document.body.querySelector<HTMLButtonElement>('.sheet__cabinet-button')
    if (!button) throw new Error('Expected cabinet field button')
    expect(button.textContent?.trim()).toBe('Другая')

    button.click()
    await flushPromises()
    const options = [
      ...document.body.querySelectorAll<HTMLButtonElement>('.cabinet-picker__option'),
    ]
    const optionByName = (name: string) =>
      options.find((option) => option.querySelector('.cabinet-picker__name')?.textContent === name)
    expect(optionByName('Полный')).not.toBeUndefined()
    expect(optionByName('Другая')?.classList.contains('selected')).toBe(true)

    optionByName('Полный')?.click()
    await flushPromises()

    expect(document.body.querySelector('.cabinet-picker')).toBeNull()
    expect(button.textContent?.trim()).toBe('Полный')
    expect(shelfBookIds(otherShelf.id)).toEqual([])
    expect(cabinetShelves(full.id)).toHaveLength(2)
    expect(cabinetBooks(full.id).map((entry) => entry.id)).toContain(book.id)
    expect(shelfBookIds(fullShelf.id)).toHaveLength(4)
  })
})

describe('BookSheet reading progress', () => {
  it('shows the reading progress and updates it when the page changes', async () => {
    const book = await addOrThrow({ title: 'Книга', pages: 200 })
    await setProgress(book.id, 50)
    store.activeBookId = book.id

    shell = mount(BookSheet, {
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    await flushPromises()

    const bar = document.body.querySelector<HTMLElement>('.sheet__meta .sheet__progress')
    const fill = document.body.querySelector<HTMLElement>('.sheet__progress-fill')
    if (!bar || !fill) throw new Error('Expected the reading progress bar')

    expect(bar.getAttribute('role')).toBe('progressbar')
    expect(bar.querySelector('input')).toBeNull()
    expect(bar.getAttribute('aria-valuenow')).toBe('25')
    expect(fill.style.width).toBe('25%')
    expect(bar.textContent).toContain('25%')

    const pageInput = document.body.querySelector<HTMLInputElement>(
      '.sheet__grid input[type="number"]',
    )
    if (!pageInput) throw new Error('Expected the progress input')
    pageInput.value = '100'
    pageInput.dispatchEvent(new Event('change'))
    await flushPromises()

    expect(store.books[0].currentPage).toBe(100)
    expect(store.books[0].status).toBe('reading')
    expect(bar.getAttribute('aria-valuenow')).toBe('50')
    expect(fill.style.width).toBe('50%')
    expect(bar.textContent).toContain('50%')
  })

  it('shows 100% for a finished book with no page count and 0% for a wanted one', async () => {
    const finished = await addOrThrow({ title: 'Готовая', status: 'finished' })
    store.activeBookId = finished.id
    shell = mount(BookSheet, {
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    await flushPromises()

    const bar = document.body.querySelector<HTMLElement>('.sheet__meta .sheet__progress')
    if (!bar) throw new Error('Expected the reading progress bar')
    expect(bar.getAttribute('aria-valuenow')).toBe('100')
    expect(bar.textContent).toContain('100%')

    const wanted = await addOrThrow({ title: 'В планах', pages: 150 })
    store.activeBookId = wanted.id
    await flushPromises()
    expect(bar.getAttribute('aria-valuenow')).toBe('0')
    expect(bar.textContent).toContain('0%')
  })
})

describe('BookSheet size from pages', () => {
  it('recomputes thickness when the page count changes and keeps manual edits', async () => {
    const book = await addOrThrow({ title: 'Книга', pages: 328, size: { ...THICK } })
    store.activeBookId = book.id
    shell = mount(BookSheet, {
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    await flushPromises()

    const inputs = document.body.querySelectorAll<HTMLInputElement>(
      '.sheet__grid input[type="number"]',
    )
    const pagesInput = inputs[1]
    const thicknessInput = inputs[4]
    if (!pagesInput || !thicknessInput) throw new Error('Expected page and thickness inputs')

    pagesInput.value = '328'
    pagesInput.dispatchEvent(new Event('change'))
    await flushPromises()
    expect(store.books[0].size).toEqual({ width: 140, height: 200, thickness: 20 })
    expect(thicknessInput.value).toBe('20')

    thicknessInput.value = '27'
    thicknessInput.dispatchEvent(new Event('change'))
    await flushPromises()
    expect(store.books[0].size?.thickness).toBe(27)

    pagesInput.value = '500'
    pagesInput.dispatchEvent(new Event('change'))
    await flushPromises()
    expect(store.books[0].size).toEqual({ width: 140, height: 200, thickness: 30 })
  })
})

describe('BookSheet size sliders', () => {
  it('renders width, height and thickness sliders and previews drags before saving', async () => {
    const book = await addOrThrow({
      title: 'Книга',
      size: { width: 140, height: 200, thickness: 20 },
    })
    store.activeBookId = book.id
    shell = mount(BookSheet, {
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    await flushPromises()

    const ranges = [...document.body.querySelectorAll<HTMLInputElement>('.size-slider__range')]
    expect(ranges).toHaveLength(3)
    expect(ranges.map((range) => [range.min, range.max])).toEqual([
      ['60', '400'],
      ['80', '500'],
      ['2', '120'],
    ])
    const widthRange = ranges[0]
    if (!widthRange) throw new Error('Expected width slider')

    widthRange.value = '180'
    widthRange.dispatchEvent(new Event('input'))
    await flushPromises()
    expect(store.books[0].size?.width).toBe(140)
    expect(shell.findComponent({ name: 'Book3D' }).props('size')).toEqual({
      width: 180,
      height: 200,
      thickness: 20,
    })
    expect(document.body.querySelector<HTMLInputElement>('.size-slider__value input')?.value).toBe(
      '180',
    )

    widthRange.dispatchEvent(new Event('change'))
    await flushPromises()
    expect(store.books[0].size).toEqual({ width: 180, height: 200, thickness: 20 })

    const thicknessRange = ranges[2]
    if (!thicknessRange) throw new Error('Expected thickness slider')
    thicknessRange.value = '35'
    thicknessRange.dispatchEvent(new Event('input'))
    thicknessRange.dispatchEvent(new Event('change'))
    await flushPromises()
    expect(store.books[0].size).toEqual({ width: 180, height: 200, thickness: 35 })
  })
})

describe('BookSheet photo taps', () => {
  it('opens the scanner directly for the tapped face or spine without a source picker', async () => {
    const book = await addOrThrow({ title: 'Книга', spine: 'data:old-spine' })
    store.activeBookId = book.id
    shell = mount(BookSheet, {
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    await flushPromises()

    expect(document.body.querySelector('.scan__cover-input')).toBeNull()
    const inputClick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    const cases: Array<['front' | 'back' | 'spine', 'front' | 'back' | 'spine']> = [
      ['front', 'front'],
      ['back', 'back'],
      ['spine', 'spine'],
    ]
    for (const [faceName, side] of cases) {
      store.view = 'library'
      store.activeBookId = book.id
      await flushPromises()
      const face = document.body.querySelector<HTMLButtonElement>(`[data-face="${faceName}"]`)
      if (!face) throw new Error(`Expected the UV ${faceName} button`)
      face.click()
      await flushPromises()
      expect(inputClick).not.toHaveBeenCalled()
      expect(document.body.querySelector('.photo-source')).toBeNull()
      expect(store.photoEdit).toEqual({ bookId: book.id, side })
      expect(store.view).toBe('scan')
      expect(store.activeBookId).toBeNull()
    }
    vi.restoreAllMocks()
  })

  it('opens the scanner directly from a 3D preview tap', async () => {
    const book = await addOrThrow({ title: 'Книга' })
    store.activeBookId = book.id
    shell = mount(BookSheet, {
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    await flushPromises()

    shell.findComponent({ name: 'Book3D' }).vm.$emit('pickCover', 'front')
    await flushPromises()
    expect(store.photoEdit).toEqual({ bookId: book.id, side: 'front' })
    expect(store.view).toBe('scan')
    expect(store.activeBookId).toBeNull()
  })
})

describe('BookSheet material', () => {
  it('shows the current material, opens the picker and live-updates the preview', async () => {
    const book = await addOrThrow({ title: 'Книга', coverTexture: 'smooth' })
    store.activeBookId = book.id
    shell = mount(BookSheet, {
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    await flushPromises()

    const button = document.body.querySelector<HTMLButtonElement>('.field__button')
    if (!button) throw new Error('Expected the material field button')
    expect(button.textContent?.trim()).toBe('Гладкая')
    expect(
      document.body.querySelector('[data-face="front"]')?.classList.contains('material-smooth'),
    ).toBe(true)

    button.click()
    await flushPromises()
    const options = [...document.body.querySelectorAll<HTMLButtonElement>('.book-material__option')]
    expect(options).toHaveLength(3)
    options[0]?.click()
    await flushPromises()

    expect(book.coverTexture).toBe('paper')
    expect(button.textContent?.trim()).toBe('Бумажная')
    expect(
      document.body.querySelector('[data-face="front"]')?.classList.contains('material-paper'),
    ).toBe(true)
    expect(document.body.querySelector('.book-material')).toBeNull()
  })

  it('keeps the material picker open state in sync when another book is opened', async () => {
    const first = await addOrThrow({ title: 'Первая' })
    const second = await addOrThrow({ title: 'Вторая', coverTexture: 'comic' })
    await setCoverTexture(first.id, 'smooth')
    store.activeBookId = first.id
    shell = mount(BookSheet, {
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    await flushPromises()
    document.body.querySelector<HTMLButtonElement>('.field__button')?.click()
    await flushPromises()
    expect(document.body.querySelector('.book-material')).not.toBeNull()

    store.activeBookId = second.id
    await flushPromises()
    expect(document.body.querySelector('.book-material')).toBeNull()
    expect(document.body.querySelector('.field__button')?.textContent?.trim()).toBe('Комикс')
  })
})

describe('BookSheet page color', () => {
  it('shows the current page color, opens the picker and updates the 3D preview', async () => {
    const book = await addOrThrow({ title: 'Книга', pageColor: 'aged' })
    store.activeBookId = book.id
    shell = mount(BookSheet, {
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    await flushPromises()

    const button = document.body.querySelector<HTMLButtonElement>('.sheet__page-color-button')
    if (!button) throw new Error('Expected the page color field button')
    expect(button.textContent?.trim()).toBe('Пожелтевшие')
    expect(shell.findComponent({ name: 'Book3D' }).props('pageColor')).toBe('aged')

    button.click()
    await flushPromises()
    const options = [
      ...document.body.querySelectorAll<HTMLButtonElement>('button.book-pages__option'),
    ]
    expect(options).toHaveLength(5)
    options[4]?.click()
    await flushPromises()

    expect(book.pageColor).toBe('black')
    expect(button.textContent?.trim()).toBe('Чёрные')
    expect(shell.findComponent({ name: 'Book3D' }).props('pageColor')).toBe('black')
    expect(document.body.querySelector('.book-pages')).toBeNull()
  })

  it('labels a custom page color and resets the picker when another book opens', async () => {
    const first = await addOrThrow({ title: 'Первая', pageColor: '#3b82f6' })
    const second = await addOrThrow({ title: 'Вторая', pageColor: 'white' })
    store.activeBookId = first.id
    shell = mount(BookSheet, {
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    await flushPromises()

    const button = document.body.querySelector<HTMLButtonElement>('.sheet__page-color-button')
    expect(button?.textContent?.trim()).toBe('Свой цвет')
    expect(shell.findComponent({ name: 'Book3D' }).props('pageColor')).toBe('#3b82f6')
    button?.click()
    await flushPromises()
    expect(document.body.querySelector('.book-pages')).not.toBeNull()

    store.activeBookId = second.id
    await flushPromises()
    expect(document.body.querySelector('.book-pages')).toBeNull()
    expect(button?.textContent?.trim()).toBe('Белые')
  })
})

describe('BookSheet photo enhancement', () => {
  it('enhances stored photos from the sheet action and saves the result', async () => {
    const book = await addOrThrow({
      title: 'Книга',
      cover: 'data:image/jpeg;base64,cover',
      spine: 'data:image/jpeg;base64,spine',
    })
    store.activeBookId = book.id
    photoMocks.enhanceBookPhotos.mockReset()
    photoMocks.enhanceBookPhotos.mockResolvedValue({
      cover: 'data:image/jpeg;base64,cover2',
      coverBack: 'data:image/jpeg;base64,back2',
      spine: 'data:image/jpeg;base64,spine2',
      changed: true,
    })
    shell = mount(BookSheet, {
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    await flushPromises()

    const button = document.body.querySelector<HTMLButtonElement>('.sheet__enhance')
    expect(button?.textContent?.trim()).toBe('Улучшить фото')
    expect(photoMocks.enhanceBookPhotos).not.toHaveBeenCalled()
    button?.click()
    await flushPromises()

    expect(photoMocks.enhanceBookPhotos).toHaveBeenCalledWith(book)
    expect(book.cover).toBe('data:image/jpeg;base64,cover2')
    expect(book.coverBack).toBe('data:image/jpeg;base64,back2')
    expect(book.spine).toBe('data:image/jpeg;base64,spine2')
    expect(button?.disabled).toBe(false)
  })

  it('hides the action when the book has no photos', async () => {
    const book = await addOrThrow({ title: 'Без фото' })
    store.activeBookId = book.id
    shell = mount(BookSheet, {
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    await flushPromises()
    expect(document.body.querySelector('.sheet__enhance')).toBeNull()
  })
})

describe('BookSheet quotes', () => {
  it('leaves quotes and notes to their own context-menu modal', async () => {
    const book = await addOrThrow({ title: 'Книга' })
    store.activeBookId = book.id
    shell = mount(BookSheet, {
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    await flushPromises()

    expect(document.body.querySelector('.quotes')).toBeNull()
    expect(document.body.textContent).not.toContain('Цитаты и заметки')
  })
})
