import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '../i18n'
import type { RowStore } from '../persistence'
import { SHELF_PLANK_END } from '../shelf'
import {
  addBook,
  addCabinet,
  addShelf,
  cabinetShelves,
  initStore,
  resetStoreForTests,
  setCabinetWallpaper,
  setStatus,
  shelfBookIds,
  store,
} from '../store'
import LibraryView from './LibraryView.vue'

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

function pointerEvent(
  type: string,
  x: number,
  y: number,
  pointerType: 'mouse' | 'touch' = 'mouse',
  pointerId = 1,
): PointerEvent {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: 0,
  })
  Object.defineProperty(event, 'pointerType', { value: pointerType })
  Object.defineProperty(event, 'pointerId', { value: pointerId })
  return event as unknown as PointerEvent
}

function rect(left: number, width = 70): DOMRect {
  return {
    x: left,
    y: 0,
    left,
    right: left + width,
    top: 0,
    bottom: 100,
    width,
    height: 100,
    toJSON: () => ({}),
  } as DOMRect
}

const mounted: VueWrapper[] = []

function mainShelfId(): string {
  const shelf = cabinetShelves(store.activeCabinetId)[0]
  if (!shelf) throw new Error('Expected an active shelf')
  return shelf.id
}

async function mountLibrary() {
  const wrapper = mount(LibraryView, {
    global: { plugins: [i18n] },
    attachTo: document.body,
  })
  mounted.push(wrapper)
  await flushPromises()
  return wrapper
}

function visibleBookTitles(wrapper: VueWrapper): Array<string | undefined> {
  return wrapper
    .findAll('.book-slot:not(.book-slot--filtered):not(.book-slot--lifted) > .book')
    .map((book) => book.attributes('title'))
}

function layoutBooks(wrapper: VueWrapper) {
  const shelf = wrapper.find('.shelf').element as HTMLElement
  const books = wrapper.findAll('.shelf .book')
  books.forEach((book, index) => {
    book.element.getBoundingClientRect = () => rect(index * 80)
  })
  Object.defineProperty(document, 'elementsFromPoint', {
    configurable: true,
    value: () => [shelf],
  })
  return { shelf, books }
}

/** Spine rects follow the current DOM order, so reorders move their rects too. */
function dynamicSpineRects(): void {
  const original = HTMLElement.prototype.getBoundingClientRect
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.matches('.shelf [data-spine]')) {
      const shelf = this.closest('.shelf')
      const spines = shelf ? [...shelf.querySelectorAll('[data-spine]')] : []
      return rect(Math.max(0, spines.indexOf(this)) * 80)
    }
    return original.call(this)
  })
}

let mem: MemoryRowStore

beforeEach(async () => {
  resetStoreForTests()
  mem = new MemoryRowStore()
  await initStore(mem)
  await addBook({ title: 'A' })
  await addBook({ title: 'B' })
  await addBook({ title: 'C' })
})

afterEach(() => {
  while (mounted.length) mounted.pop()?.unmount()
  document.body.innerHTML = ''
  document.body.classList.remove('book-dragging')
  Reflect.deleteProperty(document, 'elementsFromPoint')
  vi.restoreAllMocks()
})

describe('LibraryView reordering', () => {
  it('moves a book with a mouse drag', async () => {
    const wrapper = await mountLibrary()
    const { books } = layoutBooks(wrapper)
    const ids = store.books.map((book) => book.id)

    books[1].element.dispatchEvent(pointerEvent('pointerdown', 120, 50))
    window.dispatchEvent(pointerEvent('pointermove', 130, 50))
    await flushPromises()
    // While grabbed over its shelf, the shelf copy is hidden but its slot
    // stays at full width as the prepared gap, and the ghost follows the pointer.
    expect(wrapper.findAll('.shelf .book')).toHaveLength(3)
    expect(visibleBookTitles(wrapper)).toEqual(['A', 'C'])
    const lifted = wrapper.find('.book-slot--lifted')
    expect(lifted.attributes('style')).toContain('width: 32.4px')
    expect(lifted.attributes('inert')).toBeDefined()
    expect(lifted.attributes('aria-hidden')).toBe('true')
    // The ambient row shadow would otherwise linger behind the prepared gap.
    expect(wrapper.find('.shelf__books-track--lifting').exists()).toBe(true)
    const ghost = document.body.querySelector('.drag-ghost') as HTMLElement | null
    expect(ghost).not.toBeNull()
    // Grabbed at (120, 50) on a book at left 80/top 0: moving 10 px right
    // carries the ghost by 10 px instead of snapping under the cursor.
    expect(ghost?.style.left).toBe('90px')
    expect(ghost?.style.top).toBe('0px')

    window.dispatchEvent(pointerEvent('pointermove', 10, 50))
    window.dispatchEvent(pointerEvent('pointerup', 10, 50))
    await flushPromises()

    expect(wrapper.findAll('.shelf .book-slot > .book')).toHaveLength(3)
    expect(shelfBookIds(mainShelfId())).toEqual([ids[1], ids[0], ids[2]])
  })

  it('moves the prepared gap along the shelf while dragging, then drops into it', async () => {
    const wrapper = await mountLibrary()
    const { books } = layoutBooks(wrapper)
    const ids = store.books.map((book) => book.id)

    books[1].element.dispatchEvent(pointerEvent('pointerdown', 120, 50))
    window.dispatchEvent(pointerEvent('pointermove', 130, 50))
    await flushPromises()
    expect(wrapper.findAll('.shelf .book').map((book) => book.attributes('title'))).toEqual([
      'A',
      'B',
      'C',
    ])
    expect(wrapper.find('.book-slot--lifted').attributes('style')).toContain('width: 32.4px')

    // Drag past C: neighbours part and the invisible grabbed slot becomes the gap.
    window.dispatchEvent(pointerEvent('pointermove', 235, 50))
    await flushPromises()
    expect(wrapper.findAll('.shelf .book').map((book) => book.attributes('title'))).toEqual([
      'A',
      'C',
      'B',
    ])
    expect(visibleBookTitles(wrapper)).toEqual(['A', 'C'])
    expect(wrapper.find('.book-slot--lifted').attributes('style')).toContain('width: 32.4px')

    // Drag back to the very start: books part again at the new position.
    window.dispatchEvent(pointerEvent('pointermove', 10, 50))
    await flushPromises()
    expect(wrapper.findAll('.shelf .book').map((book) => book.attributes('title'))).toEqual([
      'B',
      'A',
      'C',
    ])

    window.dispatchEvent(pointerEvent('pointermove', 235, 50))
    window.dispatchEvent(pointerEvent('pointerup', 235, 50))
    await flushPromises()
    expect(shelfBookIds(mainShelfId())).toEqual([ids[0], ids[2], ids[1]])
  })

  it('flies the released ghost into the prepared slot before revealing the shelf copy', async () => {
    const wrapper = await mountLibrary()
    const { books } = layoutBooks(wrapper)
    const ids = store.books.map((book) => book.id)

    books[1].element.dispatchEvent(pointerEvent('pointerdown', 120, 50))
    window.dispatchEvent(pointerEvent('pointermove', 130, 50))
    await flushPromises()
    window.dispatchEvent(pointerEvent('pointermove', 235, 50))
    window.dispatchEvent(pointerEvent('pointerup', 235, 50))
    await flushPromises()

    const ghost = document.body.querySelector('.drag-ghost--dropping') as HTMLElement | null
    expect(ghost).not.toBeNull()
    expect(ghost?.style.getPropertyValue('--drop-x')).not.toBe('')
    expect(ghost?.style.getPropertyValue('--drop-y')).not.toBe('')
    // The real spine stays hidden while the 3D ghost is still flying in.
    expect(wrapper.findAll('.book-slot--settling')).toHaveLength(1)
    // The landing ghost lives inside the target slot, so right neighbours
    // naturally paint above its cover instead of being covered by it.
    expect(wrapper.find('.book-slot--settling .drag-ghost--dropping').exists()).toBe(true)
    expect(shelfBookIds(mainShelfId())).toEqual([ids[0], ids[2], ids[1]])

    ghost?.dispatchEvent(new Event('animationend'))
    await flushPromises()
    expect(wrapper.findAll('.book-slot--settling')).toHaveLength(0)
    expect(visibleBookTitles(wrapper)).toEqual(['A', 'C', 'B'])
    await new Promise((resolve) => setTimeout(resolve, 80))
    await flushPromises()
    expect(document.body.querySelector('.drag-ghost--dropping')).toBeNull()
    expect(document.body.querySelector('.drag-ghost')).toBeNull()
  })

  it('flies into the final slot when released on another shelf without a final pointermove', async () => {
    const second = await addShelf(store.activeCabinetId)
    if (!second) throw new Error('Expected a second shelf')
    await addBook({ title: 'D' }, second.id)
    const wrapper = await mountLibrary()
    const shelves = wrapper.findAll('.shelf')
    const ids = store.books.map((book) => book.id)
    const dId = store.books.find((book) => book.title === 'D')?.id
    dynamicSpineRects()

    let shelfUnder = shelves[0].element as HTMLElement
    Object.defineProperty(document, 'elementsFromPoint', {
      configurable: true,
      value: () => [shelfUnder],
    })

    shelves[0].findAll('.book')[1].element.dispatchEvent(pointerEvent('pointerdown', 120, 50))
    window.dispatchEvent(pointerEvent('pointermove', 130, 50))
    await flushPromises()
    expect(shelves[0].find('.book-slot--lifted').exists()).toBe(true)

    // Release on the second shelf with no pointermove preparing a slot there:
    // the drop still has to measure the book's real landing slot after moveBook.
    shelfUnder = shelves[1].element as HTMLElement
    window.dispatchEvent(pointerEvent('pointerup', 60, 50))
    await flushPromises()

    expect(shelfBookIds(mainShelfId())).toEqual([ids[0], ids[2]])
    expect(shelfBookIds(second.id)).toEqual([dId, ids[1]])
    const ghost = document.body.querySelector('.drag-ghost--dropping') as HTMLElement | null
    expect(ghost).not.toBeNull()
    expect(ghost?.classList.contains('drag-ghost--flying')).toBe(true)
    // Released at left 60 - 40 = 20; B lands after D at left 80 => dx = 60px.
    expect(ghost?.style.getPropertyValue('--drop-x')).toBe('60px')
    expect(ghost?.style.getPropertyValue('--drop-y')).toBe('0px')
  })

  it('keeps every shelf row at the same fixed height regardless of contents', async () => {
    const second = await addShelf(store.activeCabinetId)
    if (!second) throw new Error('Expected a second shelf')
    const third = await addShelf(store.activeCabinetId)
    if (!third) throw new Error('Expected a third shelf')
    await addBook({ title: 'Short', size: { width: 80, height: 80, thickness: 10 } }, second.id)
    const wrapper = await mountLibrary()
    const shelves = wrapper.findAll('.shelf')
    expect(shelves).toHaveLength(3)
    // One tall-book row height for a mixed-height shelf, a short-book shelf
    // and an empty shelf, so the spacing between planks is always identical.
    for (let index = 0; index < 3; index += 1) {
      expect(shelves[index].find('.shelf__row').attributes('style')).toContain('min-height: 228px')
    }

    dynamicSpineRects()
    let shelfUnder = shelves[0].element as HTMLElement
    Object.defineProperty(document, 'elementsFromPoint', {
      configurable: true,
      value: () => [shelfUnder],
    })
    shelves[0].findAll('.book')[1].element.dispatchEvent(pointerEvent('pointerdown', 120, 50))
    window.dispatchEvent(pointerEvent('pointermove', 130, 50))
    await flushPromises()
    shelfUnder = shelves[1].element as HTMLElement
    window.dispatchEvent(pointerEvent('pointermove', 60, 180))
    await flushPromises()
    window.dispatchEvent(pointerEvent('pointerup', 60, 180))
    await flushPromises()
    for (let index = 0; index < 3; index += 1) {
      expect(shelves[index].find('.shelf__row').attributes('style')).toContain('min-height: 228px')
    }
  })

  it('measures the final insertion index when pointerup differs from the last hover', async () => {
    const wrapper = await mountLibrary()
    const shelf = wrapper.find('.shelf').element as HTMLElement
    const ids = shelfBookIds(mainShelfId())
    Object.defineProperty(document, 'elementsFromPoint', {
      configurable: true,
      value: () => [shelf],
    })
    dynamicSpineRects()

    const books = wrapper.findAll('.shelf .book')
    books[1].element.dispatchEvent(pointerEvent('pointerdown', 120, 50))
    window.dispatchEvent(pointerEvent('pointermove', 130, 50))
    await flushPromises()

    // Releasing further right lands after C even though the last hovered slot
    // was still at B's old position; the ghost must fly to the final slot.
    window.dispatchEvent(pointerEvent('pointerup', 235, 50))
    await flushPromises()

    expect(shelfBookIds(mainShelfId())).toEqual([ids[0], ids[2], ids[1]])
    const ghost = document.body.querySelector('.drag-ghost--dropping') as HTMLElement | null
    expect(ghost).not.toBeNull()
    // Released at left 235 - 40 = 195; B lands at index 2 (left 160) => dx = -35px.
    expect(ghost?.style.getPropertyValue('--drop-x')).toBe('-35px')
  })

  it('keeps the settling slot untransformed so the fixed ghost stays in viewport coords', () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    const settling = css.match(/\.book-slot--settling \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(settling).toContain('transform: none !important')
    expect(settling).toContain('transition: none !important')
  })

  it('prepares a gap on another shelf and closes the source shelf gap', async () => {
    const second = await addShelf(store.activeCabinetId)
    if (!second) throw new Error('Expected a second shelf')
    await addBook({ title: 'D' }, second.id)
    const wrapper = await mountLibrary()
    const shelves = wrapper.findAll('.shelf')
    const ids = store.books.map((book) => book.id)
    shelves[0].findAll('.book').forEach((book, index) => {
      book.element.getBoundingClientRect = () => rect(index * 80)
    })
    shelves[1].find('.book').element.getBoundingClientRect = () => rect(0)

    let shelfUnder = shelves[0].element as HTMLElement
    Object.defineProperty(document, 'elementsFromPoint', {
      configurable: true,
      value: () => [shelfUnder],
    })

    shelves[0].findAll('.book')[1].element.dispatchEvent(pointerEvent('pointerdown', 120, 50))
    window.dispatchEvent(pointerEvent('pointermove', 130, 50))
    await flushPromises()
    expect(shelves[0].find('.book-slot--lifted').attributes('style')).toContain('width: 32.4px')

    shelfUnder = shelves[1].element as HTMLElement
    window.dispatchEvent(pointerEvent('pointermove', 60, 180))
    await flushPromises()

    // The source shelf's grabbed slot closes, while the target shelf inserts a
    // hidden full-width placeholder after D to reserve the drop position.
    expect(shelves[0].find('.book-slot--lifted').attributes('style')).toContain('width: 0px')
    expect(shelves[1].findAll('.book').map((book) => book.attributes('title'))).toEqual(['D', 'B'])
    expect(shelves[1].find('.book-slot--lifted').attributes('style')).toContain('width: 32.4px')
    expect(shelves[1].findAll('.book-slot--lifted')).toHaveLength(1)

    window.dispatchEvent(pointerEvent('pointerup', 60, 180))
    await flushPromises()
    expect(shelfBookIds(mainShelfId())).toEqual([ids[0], ids[2]])
    expect(shelfBookIds(second.id)).toEqual([store.books.find((b) => b.title === 'D')?.id, ids[1]])
    expect(shelves[1].findAll('.book-slot--lifted')).toHaveLength(0)
    expect(shelves[1].findAll('.book').map((book) => book.attributes('title'))).toEqual(['D', 'B'])
  })

  it('rejects dropping a book onto a full shelf and keeps it on the source shelf', async () => {
    const own = Object.getOwnPropertyDescriptor(document.documentElement, 'clientWidth')
    Object.defineProperty(document.documentElement, 'clientWidth', {
      configurable: true,
      value: 240,
    })
    try {
      const thick = { width: 140, height: 200, thickness: 40 }
      const full = await addShelf(store.activeCabinetId)
      if (!full) throw new Error('Expected a full shelf')
      for (let i = 0; i < 4; i++) await addBook({ title: `Толстая ${i}`, size: thick }, full.id)
      const wrapper = await mountLibrary()
      const shelves = wrapper.findAll('.shelf')
      const source = shelves[0]
      const target = shelves[1]
      const ids = shelfBookIds(mainShelfId())
      const movedId = ids[0]

      source.findAll('.book').forEach((book, index) => {
        book.element.getBoundingClientRect = () => rect(index * 80)
      })
      target.findAll('.book').forEach((book, index) => {
        book.element.getBoundingClientRect = () => rect(index * 22)
      })
      let shelfUnder = source.element as HTMLElement
      Object.defineProperty(document, 'elementsFromPoint', {
        configurable: true,
        value: () => [shelfUnder],
      })

      source.findAll('.book')[0].element.dispatchEvent(pointerEvent('pointerdown', 20, 50))
      window.dispatchEvent(pointerEvent('pointermove', 30, 50))
      await flushPromises()
      shelfUnder = target.element as HTMLElement
      window.dispatchEvent(pointerEvent('pointermove', 60, 180))
      await flushPromises()
      expect(target.find('.book-slot--lifted').exists()).toBe(true)

      window.dispatchEvent(pointerEvent('pointerup', 60, 180))
      await flushPromises()

      expect(shelfBookIds(mainShelfId())).toEqual(ids)
      expect(shelfBookIds(full.id)).toHaveLength(4)
      expect(shelfBookIds(full.id)).not.toContain(movedId)
      expect(store.toast).toBe(i18n.global.t('shelf.full'))
      expect(document.body.querySelector('.drag-ghost')).toBeNull()
      expect(target.find('.book-slot--settling').exists()).toBe(false)
    } finally {
      if (own) Object.defineProperty(document.documentElement, 'clientWidth', own)
      else Reflect.deleteProperty(document.documentElement, 'clientWidth')
    }
  })

  it('reorders a book on touch on the first drag move, without a hold delay', async () => {
    const wrapper = await mountLibrary()
    const { books } = layoutBooks(wrapper)
    const ids = store.books.map((book) => book.id)

    books[0].element.dispatchEvent(pointerEvent('pointerdown', 30, 50, 'touch', 8))
    // The touchmove guard exists from pointerdown, but only blocks the
    // browser's scroll once the first drag move has actually lifted the book.
    const earlyMove = new Event('touchmove', { bubbles: true, cancelable: true })
    window.dispatchEvent(earlyMove)
    expect(earlyMove.defaultPrevented).toBe(false)

    window.dispatchEvent(pointerEvent('pointermove', 40, 62, 'touch', 8))
    await flushPromises()
    expect(document.body.classList.contains('book-dragging')).toBe(true)
    expect(wrapper.find('.book-slot--lifted').exists()).toBe(true)
    const dragMove = new Event('touchmove', { bubbles: true, cancelable: true })
    window.dispatchEvent(dragMove)
    expect(dragMove.defaultPrevented).toBe(true)

    window.dispatchEvent(pointerEvent('pointermove', 235, 50, 'touch', 8))
    window.dispatchEvent(pointerEvent('pointerup', 235, 50, 'touch', 8))
    await flushPromises()

    expect(document.body.classList.contains('book-dragging')).toBe(false)
    expect(shelfBookIds(mainShelfId())).toEqual([ids[1], ids[2], ids[0]])
  })

  it('does not lift a book on touch while the finger just rests on it', async () => {
    vi.useFakeTimers()
    try {
      const wrapper = await mountLibrary()
      const { books } = layoutBooks(wrapper)
      const ids = store.books.map((book) => book.id)

      books[1].element.dispatchEvent(pointerEvent('pointerdown', 120, 50, 'touch', 12))
      await vi.advanceTimersByTimeAsync(980)
      await flushPromises()

      expect(document.body.classList.contains('book-dragging')).toBe(false)
      expect(wrapper.find('.book-slot--lifted').exists()).toBe(false)
      expect(document.body.querySelector('.context-menu__title')).toBeNull()
      expect(store.activeBookId).toBeNull()

      window.dispatchEvent(pointerEvent('pointerup', 120, 50, 'touch', 12))
      await flushPromises()
      expect(shelfBookIds(mainShelfId())).toEqual(ids)
    } finally {
      vi.useRealTimers()
    }
  })

  it('grabs a touch book on a straight vertical drag and moves it to another shelf', async () => {
    const second = await addShelf(store.activeCabinetId)
    if (!second) throw new Error('Expected a second shelf')
    await addBook({ title: 'D' }, second.id)
    const wrapper = await mountLibrary()
    const shelves = wrapper.findAll('.shelf')
    const ids = store.books.map((book) => book.id)
    const dId = store.books.find((book) => book.title === 'D')?.id
    dynamicSpineRects()

    let shelfUnder = shelves[0].element as HTMLElement
    Object.defineProperty(document, 'elementsFromPoint', {
      configurable: true,
      value: () => [shelfUnder],
    })

    shelves[0]
      .findAll('.book')[0]
      .element.dispatchEvent(pointerEvent('pointerdown', 30, 50, 'touch', 13))
    // Straight down past the slop, no sideways nudge or hold needed.
    window.dispatchEvent(pointerEvent('pointermove', 30, 80, 'touch', 13))
    await flushPromises()
    expect(document.body.classList.contains('book-dragging')).toBe(true)

    shelfUnder = shelves[1].element as HTMLElement
    window.dispatchEvent(pointerEvent('pointermove', 60, 180, 'touch', 13))
    await flushPromises()
    expect(shelves[1].find('.book-slot--lifted').exists()).toBe(true)

    window.dispatchEvent(pointerEvent('pointerup', 60, 180, 'touch', 13))
    await flushPromises()
    expect(shelfBookIds(mainShelfId())).toEqual([ids[1], ids[2]])
    expect(shelfBookIds(second.id)).toEqual([dId, ids[0]])
  })

  it('does not open a modal when a mouse press is held without dragging', async () => {
    vi.useFakeTimers()
    try {
      const wrapper = await mountLibrary()
      const { books } = layoutBooks(wrapper)
      const ids = store.books.map((book) => book.id)

      books[0].element.dispatchEvent(pointerEvent('pointerdown', 30, 50, 'mouse', 14))
      await vi.advanceTimersByTimeAsync(980)
      await flushPromises()

      expect(document.body.querySelector('.context-menu__title')).toBeNull()
      expect(store.activeBookId).toBeNull()
      expect(document.body.classList.contains('book-dragging')).toBe(false)
      expect(shelfBookIds(mainShelfId())).toEqual(ids)
      window.dispatchEvent(pointerEvent('pointerup', 30, 50, 'mouse', 14))
    } finally {
      vi.useRealTimers()
    }
  })

  it('auto-scrolls the library when dragging near the top or bottom edge', async () => {
    vi.useFakeTimers()
    try {
      const wrapper = await mountLibrary()
      const { books } = layoutBooks(wrapper)
      const view = wrapper.element as HTMLElement
      Object.defineProperty(view, 'scrollTop', {
        value: 200,
        writable: true,
        configurable: true,
      })
      view.getBoundingClientRect = () =>
        ({
          x: 0,
          y: 0,
          left: 0,
          right: 400,
          top: 0,
          bottom: 600,
          width: 400,
          height: 600,
          toJSON: () => ({}),
        }) as DOMRect

      books[0].element.dispatchEvent(pointerEvent('pointerdown', 30, 50))
      window.dispatchEvent(pointerEvent('pointermove', 40, 50))
      window.dispatchEvent(pointerEvent('pointermove', 200, 592))
      await vi.advanceTimersByTimeAsync(40)
      const scrolledDown = view.scrollTop
      expect(scrolledDown).toBeGreaterThan(200)

      window.dispatchEvent(pointerEvent('pointermove', 200, 4))
      await vi.advanceTimersByTimeAsync(40)
      expect(view.scrollTop).toBeLessThan(scrolledDown)

      window.dispatchEvent(pointerEvent('pointerup', 200, 4))
      await flushPromises()
    } finally {
      vi.useRealTimers()
    }
  })

  it('grabs on a vertical touch drag and keeps shelf horizontal scroll disabled', async () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    const bookRule = css.match(/\.book \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(bookRule).toContain('touch-action: none')
    const shelfRule = css.match(/\.shelf__books \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(shelfRule).toContain('overflow: clip')
    expect(shelfRule).not.toContain('overflow-x: auto')
    const rowRule = css.match(/\.shelf__row \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(rowRule).toContain('width: 100%')
    expect(rowRule).not.toContain('max-content')

    const wrapper = await mountLibrary()
    const { books } = layoutBooks(wrapper)
    const shelf = wrapper.find('.shelf__books').element as HTMLElement
    let scrollLeft = 0
    Object.defineProperty(shelf, 'scrollLeft', {
      configurable: true,
      get: () => scrollLeft,
      set: (value: number) => {
        scrollLeft = value
      },
    })

    books[0].element.dispatchEvent(pointerEvent('pointerdown', 30, 50, 'touch', 17))
    window.dispatchEvent(pointerEvent('pointermove', 30, 130, 'touch', 17))
    await flushPromises()

    expect(scrollLeft).toBe(0)
    expect(document.body.classList.contains('book-dragging')).toBe(true)
    expect(document.body.querySelector('.drag-ghost')).not.toBeNull()

    window.dispatchEvent(pointerEvent('pointerup', 30, 130, 'touch', 17))
    await flushPromises()
  })
})

describe('LibraryView status tabs', () => {
  it('shows four tabs with icons in the requested order', async () => {
    const wrapper = await mountLibrary()
    const tabs = wrapper.findAll('.library__tabs button')
    expect(tabs.map((button) => button.text())).toEqual([
      'Все',
      'Читаю',
      'Хочу прочитать',
      'Прочитано',
    ])
    expect(tabs.every((button) => button.find('svg.icon').exists())).toBe(true)
    expect(tabs[0].classes()).toContain('active')
  })

  it('filters shelf books by status while keeping every spine mounted to slide', async () => {
    const [a, b, c] = store.books
    await setStatus(a.id, 'want')
    await setStatus(b.id, 'reading')
    await setStatus(c.id, 'finished')
    const wrapper = await mountLibrary()
    const tabs = wrapper.findAll('.library__tabs button')

    await tabs[1].trigger('click')
    await flushPromises()
    expect(tabs[1].classes()).toContain('active')
    // Non-matching books stay in the DOM with a zero-width slot and are inert,
    // so widths can animate instead of books popping in and out.
    expect(wrapper.findAll('.shelf .book')).toHaveLength(3)
    expect(wrapper.findAll('.book-slot--filtered')).toHaveLength(2)
    expect(visibleBookTitles(wrapper)).toEqual(['B'])
    const hidden = wrapper.find('.book-slot--filtered')
    expect(hidden.attributes('style')).toContain('width: 0px')
    expect(hidden.attributes('inert')).toBeDefined()
    expect(hidden.attributes('aria-hidden')).toBe('true')
    const shown = wrapper.find('.book-slot:not(.book-slot--filtered)')
    expect(shown.attributes('style')).not.toContain('width: 0px')

    await tabs[2].trigger('click')
    await flushPromises()
    expect(visibleBookTitles(wrapper)).toEqual(['A'])

    await tabs[3].trigger('click')
    await flushPromises()
    expect(visibleBookTitles(wrapper)).toEqual(['C'])

    await tabs[0].trigger('click')
    await flushPromises()
    expect(wrapper.findAll('.book-slot--filtered')).toHaveLength(0)
    expect(visibleBookTitles(wrapper)).toEqual(['A', 'B', 'C'])
  })

  it('hides the row ambient shadow when a filter leaves no books on a shelf', async () => {
    for (const book of store.books) await setStatus(book.id, 'want')
    const wrapper = await mountLibrary()
    expect(wrapper.find('.shelf__books-track--empty').exists()).toBe(false)

    await wrapper.findAll('.library__tabs button')[3].trigger('click')
    await flushPromises()
    expect(visibleBookTitles(wrapper)).toEqual([])
    expect(wrapper.findAll('.shelf__books-track--empty')).toHaveLength(1)

    await wrapper.findAll('.library__tabs button')[0].trigger('click')
    await flushPromises()
    expect(wrapper.find('.shelf__books-track--empty').exists()).toBe(false)
  })

  it('keeps every shelf visible on all status tabs, hiding only non-matching books', async () => {
    await addShelf(store.activeCabinetId)
    const wrapper = await mountLibrary()
    expect(wrapper.findAll('.shelf-wrap')).toHaveLength(2)

    await wrapper.findAll('.library__tabs button')[1].trigger('click')
    await flushPromises()
    expect(wrapper.findAll('.shelf-wrap')).toHaveLength(2)
    expect(wrapper.findAll('.shelf')).toHaveLength(2)
    expect(visibleBookTitles(wrapper)).toEqual([])

    await wrapper.findAll('.library__tabs button')[0].trigger('click')
    await flushPromises()
    expect(wrapper.findAll('.shelf-wrap')).toHaveLength(2)
    expect(visibleBookTitles(wrapper)).toEqual(['A', 'B', 'C'])
  })

  it('opens the book menu on tap, also for a filtered book, and ignores hidden spines', async () => {
    const [a, b] = store.books
    await setStatus(a.id, 'reading')
    await setStatus(b.id, 'finished')
    const wrapper = await mountLibrary()
    await wrapper.findAll('.library__tabs button')[1].trigger('click')
    await flushPromises()

    const hidden = wrapper.find('.book-slot--filtered .book')
    await hidden.trigger('click')
    expect(document.body.querySelector('.context-menu__title')).toBeNull()
    expect(store.activeBookId).toBeNull()

    const shown = wrapper.find('.book-slot:not(.book-slot--filtered) .book')
    await shown.trigger('click')
    await flushPromises()
    expect(document.body.querySelector('.context-menu__title')?.textContent).toBe('A')
    expect(store.activeBookId).toBeNull()
    expect(store.toast).toBeNull()
  })

  it('opens the details sheet from the book menu', async () => {
    const wrapper = await mountLibrary()
    const book = store.books[0]
    await wrapper.find('.shelf .book').trigger('click')
    await flushPromises()
    expect(document.body.querySelector('.context-menu__title')?.textContent).toBe('A')

    const details = [
      ...document.body.querySelectorAll<HTMLButtonElement>('.context-menu__item'),
    ].find((button) => button.textContent?.includes('Подробнее'))
    details?.click()
    await flushPromises()
    expect(document.body.querySelector('.context-menu__title')).toBeNull()
    expect(store.activeBookId).toBe(book.id)
  })

  it('warns instead of dragging while a status filter is active', async () => {
    const wrapper = await mountLibrary()
    // All three seeded books are 'want', so this filter keeps the shelf visible.
    await wrapper.findAll('.library__tabs button')[2].trigger('click')
    await flushPromises()
    const ids = shelfBookIds(mainShelfId())
    const book = wrapper.find('.shelf .book')
    book.element.dispatchEvent(pointerEvent('pointerdown', 30, 50))
    window.dispatchEvent(pointerEvent('pointermove', 235, 50))
    window.dispatchEvent(pointerEvent('pointerup', 235, 50))
    await flushPromises()
    expect(document.body.querySelector('.drag-ghost')).toBeNull()
    expect(shelfBookIds(mainShelfId())).toEqual(ids)
    expect(store.toast).toBe(i18n.global.t('library.dragOnlyAll'))
  })

  it('warns instead of lifting on a drag attempt in a filtered tab', async () => {
    const wrapper = await mountLibrary()
    await wrapper.findAll('.library__tabs button')[2].trigger('click')
    await flushPromises()
    const book = wrapper.find('.shelf .book')
    book.element.dispatchEvent(pointerEvent('pointerdown', 30, 50, 'touch', 9))
    window.dispatchEvent(pointerEvent('pointermove', 70, 50, 'touch', 9))
    await flushPromises()
    expect(document.body.querySelector('.drag-ghost')).toBeNull()
    expect(store.toast).toBe(i18n.global.t('library.dragOnlyAll'))
    window.dispatchEvent(pointerEvent('pointerup', 70, 50, 'touch', 9))
    await flushPromises()
  })
})

describe('LibraryView search', () => {
  it('shows a 3D book thumbnail in each result and opens the book on click', async () => {
    const target = await addBook({
      title: 'Идиот',
      author: 'Фёдор Достоевский',
      cover: '/demo/cover.webp',
    })
    if (!target) throw new Error('Expected the book to fit on the shelf')
    const wrapper = await mountLibrary()

    await wrapper.find('.library__actions .round-btn').trigger('click')
    await wrapper.find('.library__search input').setValue('Идиот')
    await flushPromises()

    const results = wrapper.findAll('.result')
    expect(results).toHaveLength(1)
    expect(results[0].find('.book-face').exists()).toBe(true)
    expect(results[0].find('.book-face__cover img').attributes('src')).toBe('/demo/cover.webp')
    expect(results[0].find('.result__title').text()).toBe('Идиот')
    expect(results[0].find('.result__author').text()).toBe('Фёдор Достоевский')

    await results[0].trigger('click')
    await flushPromises()
    expect(document.body.querySelector('.context-menu__title')?.textContent).toBe('Идиот')
    expect(store.activeBookId).toBeNull()
    const details = [
      ...document.body.querySelectorAll<HTMLButtonElement>('.context-menu__item'),
    ].find((button) => button.textContent?.includes('Подробнее'))
    details?.click()
    await flushPromises()
    expect(store.activeBookId).toBe(target.id)
  })
})

describe('LibraryView shelf wood', () => {
  it('opens the wood picker on a long press on the shelf and applies the finish', async () => {
    const wrapper = await mountLibrary()
    vi.useFakeTimers()
    try {
      const shelf = wrapper.find('.shelf').element as HTMLElement
      shelf.dispatchEvent(pointerEvent('pointerdown', 30, 280, 'touch', 9))
      vi.advanceTimersByTime(460)
      await flushPromises()

      expect(document.body.querySelector('.modal__title')?.textContent).toBe('Дерево полки')
      const walnut = [...document.body.querySelectorAll<HTMLButtonElement>('.wood-card')].find(
        (card) => card.textContent?.includes('Орех'),
      )
      expect(walnut).toBeTruthy()

      walnut?.click()
      await flushPromises()
      expect(store.shelves[0].wood).toBe('walnut')
      expect(wrapper.find('.shelf__plank').attributes('style')).toContain(
        '--plank-wood-mid: #7c5237',
      )

      window.dispatchEvent(pointerEvent('pointerup', 30, 280, 'touch', 9))
      await flushPromises()
    } finally {
      vi.useRealTimers()
    }
  })

  it('cancels the shelf long press when the finger moves', async () => {
    const wrapper = await mountLibrary()
    vi.useFakeTimers()
    try {
      const shelf = wrapper.find('.shelf').element as HTMLElement
      shelf.dispatchEvent(pointerEvent('pointerdown', 30, 280, 'touch', 9))
      window.dispatchEvent(pointerEvent('pointermove', 60, 280, 'touch', 9))
      vi.advanceTimersByTime(460)
      await flushPromises()

      expect(document.body.querySelector('.modal__title')).toBeNull()
      window.dispatchEvent(pointerEvent('pointerup', 60, 280, 'touch', 9))
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('LibraryView shelf overflow', () => {
  it('keeps the wooden plank inside the fixed-width row without horizontal scrolling', async () => {
    const wrapper = await mountLibrary()
    const plank = wrapper.find('.shelf__plank').element
    expect(plank.parentElement?.classList.contains('shelf__row')).toBe(true)
    expect(plank.closest('.shelf__books')).not.toBeNull()
  })

  it('reserves the projected plank right end so the shelf is not clipped', () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    const rule = (selector: string) =>
      css.match(
        new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{[\\s\\S]*?\\n\\}`),
      )?.[0] ?? ''

    expect(rule('.shelf')).toContain(`--plank-end: ${SHELF_PLANK_END}px`)
    expect(rule('.shelf__row')).toContain(
      'padding: 12px calc(var(--plank-inset) + var(--plank-end) + var(--plank-books-gap)) 36px 10px',
    )
    expect(rule('.shelf__plank')).toContain('right: calc(var(--plank-inset) + var(--plank-end))')
  })

  it('keeps wooden plank faces square so no background seams open at the right end', () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    const radius = (selector: string): string => {
      const rule =
        css.match(
          new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{[\\s\\S]*?\\n\\}`),
        )?.[0] ?? ''
      return rule.match(/border-radius:\s*([^;]+);/)?.[1].trim() ?? ''
    }
    expect(radius('.shelf__plank-face--front')).toBe('0')
    expect(radius('.shelf__plank-face--top')).toBe('0')
    expect(radius('.shelf__plank-face--right')).toBe('0')
  })

  it('keeps shelf wrappers evenly spaced and leaves a base row min-height in CSS', () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    const rule = (selector: string) =>
      css.match(
        new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{[\\s\\S]*?\\n\\}`),
      )?.[0] ?? ''

    expect(rule('.shelf-wrap')).toContain('margin-bottom: 8px')
    expect(rule('.shelf__row')).toContain('min-height: 77px')
  })

  it('adds a shelf inside the active cabinet when the viewport narrows', async () => {
    const own = Object.getOwnPropertyDescriptor(document.documentElement, 'clientWidth')
    const setWidth = (width: number) =>
      Object.defineProperty(document.documentElement, 'clientWidth', {
        configurable: true,
        value: width,
      })
    vi.useFakeTimers()
    try {
      setWidth(240)
      const thick = { width: 140, height: 200, thickness: 40 }
      for (let i = 0; i < 2; i++) {
        await addBook({ title: `Толстая ${i}`, size: thick })
      }
      expect(store.cabinets).toHaveLength(1)
      expect(store.shelves).toHaveLength(1)
      const wrapper = await mountLibrary()
      expect(wrapper.findAll('.shelf')).toHaveLength(1)

      setWidth(160)
      window.dispatchEvent(new Event('resize'))
      vi.advanceTimersByTime(200)
      await flushPromises()

      expect(store.cabinets).toHaveLength(1)
      expect(store.shelves).toHaveLength(3)
      expect(wrapper.findAll('.shelf')).toHaveLength(3)
    } finally {
      vi.useRealTimers()
      if (own) Object.defineProperty(document.documentElement, 'clientWidth', own)
      else Reflect.deleteProperty(document.documentElement, 'clientWidth')
    }
  })
})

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

describe('LibraryView wide cabinets', () => {
  it('shows a group of cabinets with larger books, own wallpapers and no active cabinet picker', async () => {
    const first = store.cabinets[0]
    await setCabinetWallpaper(first.id, 'data:image/jpeg;base64,first-wall')
    const second = await addCabinet('Второй шкаф')
    await setCabinetWallpaper(second.id, 'data:image/jpeg;base64,second-wall')
    const secondShelf = cabinetShelves(second.id)[0]
    if (!secondShelf) throw new Error('Expected a shelf in the second cabinet')
    await addBook({ title: 'Книга второго шкафа' }, secondShelf.id)
    const restore = withViewportWidth(1400)
    try {
      const wrapper = await mountLibrary()
      expect(wrapper.find('.library__shelves').classes()).toContain('library__shelves--wide')
      // The top bar switches cabinet groups instead of picking an active cabinet.
      expect(wrapper.find('.library__shelf-name').exists()).toBe(false)
      expect(wrapper.findAll('.library__group-tabs button').map((tab) => tab.text())).toEqual([
        'Шкафы 1–2',
      ])
      const panels = wrapper.findAll('.cabinet')
      expect(panels).toHaveLength(2)
      expect(panels.map((panel) => panel.find('.cabinet__name').text())).toEqual([
        'Мой шкаф',
        'Второй шкаф',
      ])
      expect(panels[0].classes()).toContain('cabinet--active')
      expect(panels[0].classes()).toContain('cabinet--wallpaper')
      expect(panels[0].attributes('style')).toContain(
        '--cabinet-wallpaper: url(data:image/jpeg;base64,first-wall)',
      )
      expect(panels[1].attributes('style')).toContain(
        '--cabinet-wallpaper: url(data:image/jpeg;base64,second-wall)',
      )
      expect(visibleBookTitles(wrapper)).toEqual(['A', 'B', 'C', 'Книга второго шкафа'])
      // 1400px viewport uses the 1.15 book scale: a default 180 px book becomes 207 px
      // tall and its 32.4 px spine becomes 37.26 px.
      expect(wrapper.find('.book-slot').attributes('style')).toContain('width: 37.26px')
      expect(wrapper.find('.book').attributes('style')).toContain('width: 37.26px')

      await panels[1].find('.cabinet__head').trigger('click')
      await flushPromises()
      expect(store.activeCabinetId).toBe(second.id)
      expect(panels[1].classes()).toContain('cabinet--active')
    } finally {
      restore()
    }
  })

  it('pages cabinets in groups whose size follows the viewport width', async () => {
    await addCabinet('Второй шкаф')
    const third = await addCabinet('Третий шкаф')
    await addCabinet('Четвёртый шкаф')
    await addCabinet('Пятый шкаф')
    const restore = withViewportWidth(1400)
    try {
      const wrapper = await mountLibrary()
      const tabs = wrapper.findAll('.library__group-tabs button')
      expect(tabs.map((tab) => tab.text())).toEqual(['Шкафы 1–2', 'Шкафы 3–4', 'Пятый шкаф'])
      expect(
        wrapper.findAll('.cabinet').map((panel) => panel.find('.cabinet__name').text()),
      ).toEqual(['Мой шкаф', 'Второй шкаф'])

      await tabs[1].trigger('click')
      await flushPromises()
      expect(store.activeCabinetId).toBe(third.id)
      expect(
        wrapper.findAll('.cabinet').map((panel) => panel.find('.cabinet__name').text()),
      ).toEqual(['Третий шкаф', 'Четвёртый шкаф'])

      await wrapper.findAll('.library__group-tabs button')[2].trigger('click')
      await flushPromises()
      const panels = wrapper.findAll('.cabinet')
      expect(panels).toHaveLength(1)
      expect(panels[0].find('.cabinet__name').text()).toBe('Пятый шкаф')
    } finally {
      restore()
    }
  })

  it('shows more cabinets per group on wider screens', async () => {
    for (const name of ['Второй шкаф', 'Третий шкаф', 'Четвёртый шкаф', 'Пятый шкаф']) {
      await addCabinet(name)
    }
    const restore = withViewportWidth(2291)
    try {
      const wrapper = await mountLibrary()
      expect(wrapper.findAll('.library__group-tabs button').map((tab) => tab.text())).toEqual([
        'Шкафы 1–4',
        'Пятый шкаф',
      ])
      expect(wrapper.findAll('.cabinet')).toHaveLength(4)
    } finally {
      restore()
    }
  })

  it('opens cabinet settings from a panel edit button', async () => {
    const second = await addCabinet('Второй шкаф')
    const restore = withViewportWidth(1400)
    try {
      const wrapper = await mountLibrary()
      await wrapper.findAll('.cabinet')[1].find('.cabinet__edit').trigger('click')
      await flushPromises()
      expect(store.activeCabinetId).toBe(second.id)
      expect(document.body.querySelector('.modal__title')?.textContent).toBe('Мои шкафы')
    } finally {
      restore()
    }
  })

  it('draws crisp borders and the cabinet wallpaper on each wide panel', () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    const rule = (selector: string) =>
      css.match(
        new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{[\\s\\S]*?\\n\\}`),
      )?.[0] ?? ''
    const panel = rule('.library__shelves--wide .cabinet')
    expect(panel).toContain('border-radius: 20px')
    expect(panel).toContain('box-shadow:')
    expect(panel).toContain('0 0 0 1px')
    const wallpaper = rule('.library__shelves--wide .cabinet--wallpaper')
    expect(wallpaper).toContain('var(--cabinet-wallpaper)')
    // Active cabinets stay functional (add target, settings) without any
    // visual highlight on the panel or its heading.
    expect(css).not.toMatch(/\.cabinet--active[^{]*\{[^}]*box-shadow/)
    expect(css).not.toMatch(/\.cabinet--active[^{]*\.cabinet__name/)
  })

  it('stretches the cabinets to the full library height', () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    const rule = (selector: string) =>
      css.match(
        new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{[\\s\\S]*?\\n\\}`),
      )?.[0] ?? ''
    expect(rule('.library')).toContain('flex-direction: column')
    const shelves = rule('.library__shelves--wide')
    expect(shelves).toContain('flex: 1 0 auto')
    expect(shelves).toContain('align-items: stretch')
  })

  it('keeps the single active cabinet on phone widths', async () => {
    const second = await addCabinet('Второй шкаф')
    const secondShelf = cabinetShelves(second.id)[0]
    if (!secondShelf) throw new Error('Expected a shelf in the second cabinet')
    await addBook({ title: 'Книга второго шкафа' }, secondShelf.id)
    const restore = withViewportWidth(800)
    try {
      const wrapper = await mountLibrary()
      expect(wrapper.find('.library__shelves').classes()).not.toContain('library__shelves--wide')
      expect(wrapper.findAll('.cabinet')).toHaveLength(1)
      expect(wrapper.find('.cabinet__head').exists()).toBe(false)
      expect(visibleBookTitles(wrapper)).toEqual(['A', 'B', 'C'])
      expect(wrapper.find('.book-slot').attributes('style')).toContain('width: 32.4px')
    } finally {
      restore()
    }
  })
})

describe('LibraryView cabinets', () => {
  it('shows only the active cabinet shelves and switches to another cabinet with its own books and wallpaper', async () => {
    const second = await addCabinet('Второй шкаф')
    const secondShelf = cabinetShelves(second.id)[0]
    if (!secondShelf) throw new Error('Expected a shelf in the second cabinet')
    await addBook({ title: 'Книга второго шкафа' }, secondShelf.id)
    await setCabinetWallpaper(second.id, 'garden')
    const wrapper = await mountLibrary()

    expect(wrapper.find('.library__shelf-label').text()).toBe('Мой шкаф')
    expect(visibleBookTitles(wrapper)).toEqual(['A', 'B', 'C'])

    await wrapper.find('.library__shelf-name').trigger('click')
    await flushPromises()
    const row = [...document.body.querySelectorAll<HTMLButtonElement>('.picker__row')].find(
      (button) => button.textContent?.includes('Второй шкаф'),
    )
    row?.click()
    await flushPromises()

    expect(store.activeCabinetId).toBe(second.id)
    expect(wrapper.find('.library__shelf-label').text()).toBe('Второй шкаф')
    expect(visibleBookTitles(wrapper)).toEqual(['Книга второго шкафа'])
    expect(store.cabinets.find((cabinet) => cabinet.id === second.id)?.wallpaper).toBe('garden')
  })
})

describe('LibraryView add action', () => {
  it('floats a single icon button that opens a menu with book, shelf and cabinet actions', async () => {
    await mountLibrary()
    const fab = document.body.querySelector<HTMLButtonElement>('.add-fab__button')
    expect(fab).not.toBeNull()
    expect(fab?.textContent?.trim()).toBe('')
    expect(fab?.querySelector('.icon')).not.toBeNull()
    expect(document.body.querySelectorAll('.add-fab')).toHaveLength(1)
    expect(document.body.querySelectorAll('.library__actions .round-btn')).toHaveLength(2)
    expect(document.body.querySelector('.add-fab__menu')).toBeNull()

    fab?.click()
    await flushPromises()

    const items = [...document.body.querySelectorAll('.add-fab__item')].map((item) =>
      item.textContent?.trim(),
    )
    expect(items).toEqual(['Новая книга', 'Новая полка', 'Новый шкаф'])
  })

  it('styles the add button as a floating accent circle at the bottom right', () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    const rule = css.match(/\.add-fab \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(rule).toContain('position: fixed')
    expect(rule).toContain('right: calc(16px + var(--safe-right))')
    expect(rule).toContain('bottom: calc(84px + var(--safe-bottom))')
    const button = css.match(/\.add-fab__button \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(button).toContain('background: var(--wine)')
    expect(button).toContain('color: var(--color-accent-fg)')
    expect(button).toContain('border-radius: 50%')
    expect(button).not.toContain('box-shadow')
    expect(css).not.toContain('.library__new-shelf')
  })

  it('adds a shelf row from the menu and closes the menu', async () => {
    const wrapper = await mountLibrary()
    document.body.querySelector<HTMLButtonElement>('.add-fab__button')?.click()
    await flushPromises()
    const item = [...document.body.querySelectorAll<HTMLButtonElement>('.add-fab__item')].find(
      (button) => button.textContent?.includes('Новая полка'),
    )
    item?.click()
    await flushPromises()

    expect(store.shelves).toHaveLength(2)
    expect(wrapper.find('.library__shelf-list').exists()).toBe(true)
    expect(
      document.body
        .querySelector<HTMLButtonElement>('.add-fab__button')
        ?.getAttribute('aria-expanded'),
    ).toBe('false')
  })

  it('opens the book prompt from the menu and adds the typed book', async () => {
    await mountLibrary()
    document.body.querySelector<HTMLButtonElement>('.add-fab__button')?.click()
    await flushPromises()
    ;[...document.body.querySelectorAll<HTMLButtonElement>('.add-fab__item')]
      .find((button) => button.textContent?.includes('Новая книга'))
      ?.click()
    await flushPromises()

    expect(document.body.querySelector('.modal__title')?.textContent).toBe('Добавить книгу')
    const input = document.body.querySelector<HTMLInputElement>('.prompt__input')
    if (!input) throw new Error('Expected the book title prompt')
    input.value = 'Новая книга теста'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushPromises()
    document.body
      .querySelector<HTMLFormElement>('form.modal')
      ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await flushPromises()

    expect(store.books.some((book) => book.title === 'Новая книга теста')).toBe(true)
  })

  it('creates and activates a new cabinet from the menu', async () => {
    await mountLibrary()
    document.body.querySelector<HTMLButtonElement>('.add-fab__button')?.click()
    await flushPromises()
    ;[...document.body.querySelectorAll<HTMLButtonElement>('.add-fab__item')]
      .find((button) => button.textContent?.includes('Новый шкаф'))
      ?.click()
    await flushPromises()

    expect(document.body.querySelector('.modal__title')?.textContent).toBe('Новый шкаф')
    const input = document.body.querySelector<HTMLInputElement>('.prompt__input')
    if (!input) throw new Error('Expected the cabinet name prompt')
    input.value = 'Второй шкаф'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushPromises()
    document.body
      .querySelector<HTMLFormElement>('form.modal')
      ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await flushPromises()

    expect(store.cabinets).toHaveLength(2)
    expect(store.cabinets[1].name).toBe('Второй шкаф')
    expect(store.activeCabinetId).toBe(store.cabinets[1].id)
  })

  it('animates newly added rows and clips shelves while their height tweens', () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    const wrapRule = css.match(/\.shelf-wrap \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(wrapRule).toContain('grid-template-rows 0.3s cubic-bezier(0.4, 0, 0.2, 1)')
    expect(css).toMatch(
      /\.shelf-row-enter-from,\s*\.shelf-row-leave-to \{[^}]*grid-template-rows: 0fr/,
    )
    expect(css).toMatch(/\.shelf-wrap\.height-animating \{[^}]*overflow: clip/)
    expect(css).toMatch(/\.shelf-wrap\.height-animating > \.shelf \{[^}]*align-self: end/)
  })
})

describe('LibraryView shelf title', () => {
  it('shrinks the title font size so a long cabinet name fits', async () => {
    const longName = 'Фэнтези и приключения'
    const cabinet = await addCabinet(longName)
    const wrapper = await mountLibrary()
    const titles = wrapper.find('.library__titles').element as HTMLElement
    const button = wrapper.find('.library__shelf-name').element as HTMLElement
    const label = wrapper.find('.library__shelf-label').element as HTMLElement
    Object.defineProperty(titles, 'clientWidth', { configurable: true, value: 182 })
    Object.defineProperty(label, 'scrollWidth', {
      configurable: true,
      get: () =>
        Math.round(longName.length * 0.6 * (Number.parseFloat(button.style.fontSize) || 25)),
    })

    store.activeCabinetId = cabinet.id
    await flushPromises()

    expect(wrapper.find('.library__shelf-label').text()).toBe(longName)
    // 22 chars ≈ 330 px at 25 px, 160 px available for the label: 25 * 160 / 330 → min 13 px.
    expect(button.style.fontSize).toBe('13px')
  })
})

describe('LibraryView wallpaper', () => {
  it('leaves the cabinet wallpaper to the app shell outside the view transition', async () => {
    await setCabinetWallpaper(store.activeCabinetId, 'garden')
    const wrapper = await mountLibrary()
    expect(wrapper.classes()).not.toContain('library--wallpaper')
    expect((wrapper.element as HTMLElement).style.getPropertyValue('--wallpaper-layer')).toBe('')

    const css = readFileSync(resolve('src/style.css'), 'utf8')
    // The view is translated during its enter transition; a fixed backdrop
    // inside it would use the view box as its containing block and crop/zoom.
    expect(css).not.toMatch(/\.library--wallpaper/)
  })

  it('keeps the tabbar stacked above the app-shell wallpaper backdrop', () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    const tabbar = css.match(/\.tabbar \{[\s\S]*?\n\}/)?.[0] ?? ''
    // `.app--wallpaper` is an isolated stacking context, so its fixed
    // backdrop paints after a static sibling tabbar and hides the nav.
    expect(tabbar).toContain('position: relative')
    expect(tabbar).toContain('z-index: 2')
  })
})

describe('LibraryView shelf clipping', () => {
  it('does not draw a card box behind the active shelf', () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    expect(css).not.toMatch(/\.shelf--active\s*\{[^}]*background/)
  })

  it('constrains the shelf track to the viewport so long shelves scroll instead of clipping', () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    const rule = (selector: string) =>
      css.match(
        new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{[\\s\\S]*?\\n\\}`),
      )?.[0] ?? ''

    // A grid auto column grows to the max-content width of a long book row,
    // pushing the plank past the screen edge and hiding its right end.
    const wrap = rule('.shelf-wrap')
    expect(wrap).toContain('grid-template-columns: minmax(0, 1fr)')
    expect(rule('.shelf')).toContain('min-width: 0')
  })
})
