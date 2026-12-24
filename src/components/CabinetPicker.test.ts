import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { WALLPAPERS } from '../art'
import { i18n } from '../i18n'
import type { RowStore } from '../persistence'
import {
  addBook,
  addCabinet,
  cabinetShelves,
  initStore,
  resetStoreForTests,
  setCabinetWallpaper,
  shelfBookIds,
  store,
} from '../store'
import CabinetPicker from './CabinetPicker.vue'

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

const mounted: VueWrapper[] = []

async function mountPicker() {
  const wrapper = mount(CabinetPicker, {
    props: { open: true, book: store.books[0] ?? null },
    global: { plugins: [i18n] },
    attachTo: document.body,
  })
  mounted.push(wrapper)
  await flushPromises()
  return wrapper
}

function options(): HTMLButtonElement[] {
  return [...document.body.querySelectorAll<HTMLButtonElement>('.cabinet-picker__option')]
}

beforeEach(async () => {
  resetStoreForTests()
  await initStore(new MemoryRowStore())
})

afterEach(() => {
  while (mounted.length) mounted.pop()?.unmount()
  document.body.innerHTML = ''
  document.documentElement.style.overflow = ''
  document.body.style.overflow = ''
  resetStoreForTests()
})

describe('CabinetPicker', () => {
  it('lists cabinets with wallpaper previews and marks the current one as selected', async () => {
    const first = store.cabinets[0]
    await setCabinetWallpaper(first.id, 'garden')
    const second = await addCabinet('Фантастика')
    const book = await addBook({ title: 'Идиот' }, cabinetShelves(second.id)[0]?.id)
    if (!book) throw new Error('Expected the book')

    const garden = WALLPAPERS.find((wallpaper) => wallpaper.id === 'garden')
    await mountPicker()

    expect(document.body.querySelector('.modal__title')?.textContent).toBe('Шкаф')
    expect(document.body.querySelector('.cabinet-picker__book')?.textContent).toBe('Идиот')
    expect(
      options().map((option) => option.querySelector('.cabinet-picker__name')?.textContent),
    ).toEqual([first.name, 'Фантастика'])
    expect(
      options().map((option) =>
        option.querySelector('.cabinet-picker__description')?.textContent?.trim(),
      ),
    ).toEqual(['Сад · 0 книг в шкафу', 'Без обоев · 1 книга в шкафу'])

    const firstSwatch = options()[0]?.querySelector<HTMLElement>('.cabinet-picker__swatch')
    expect(firstSwatch?.style.backgroundImage).toContain(garden?.src ?? '')
    const secondSwatch = options()[1]?.querySelector<HTMLElement>('.cabinet-picker__swatch')
    expect(secondSwatch?.classList.contains('cabinet-picker__swatch--none')).toBe(true)
    expect(secondSwatch?.querySelector('.icon')).not.toBeNull()

    expect(options()[1]?.classList.contains('selected')).toBe(true)
    expect(options()[1]?.getAttribute('aria-pressed')).toBe('true')
    expect(options()[1]?.querySelector('.cabinet-picker__check')).not.toBeNull()
    expect(options()[0]?.querySelector('.cabinet-picker__check')).toBeNull()
  })

  it('shows a custom data-URL wallpaper and its label', async () => {
    const custom = 'data:image/jpeg;base64,custom-wallpaper'
    await setCabinetWallpaper(store.activeCabinetId, custom)
    await addBook({ title: 'Идиот' })
    await mountPicker()

    const swatch = options()[0]?.querySelector<HTMLElement>('.cabinet-picker__swatch')
    expect(swatch?.style.backgroundImage).toContain(custom)
    expect(options()[0]?.querySelector('.cabinet-picker__description')?.textContent?.trim()).toBe(
      'Ваши обои · 1 книга в шкафу',
    )
  })

  it('moves the book into the picked cabinet and closes', async () => {
    const first = store.cabinets[0]
    const second = await addCabinet('Фантастика')
    const book = await addBook({ title: 'Идиот' }, cabinetShelves(first.id)[0]?.id)
    if (!book) throw new Error('Expected the book')
    const wrapper = await mountPicker()

    options()[1]?.click()
    await flushPromises()

    expect(shelfBookIds(cabinetShelves(first.id)[0]?.id ?? '')).toEqual([])
    expect(shelfBookIds(cabinetShelves(second.id)[0]?.id ?? '')).toEqual([book.id])
    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})
