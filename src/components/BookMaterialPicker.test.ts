import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { i18n } from '../i18n'
import type { RowStore } from '../persistence'
import { addBook, initStore, resetStoreForTests, store } from '../store'
import BookMaterialPicker from './BookMaterialPicker.vue'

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
  const wrapper = mount(BookMaterialPicker, {
    props: { open: true, book: store.books[0] },
    global: { plugins: [i18n] },
    attachTo: document.body,
  })
  mounted.push(wrapper)
  await flushPromises()
  return wrapper
}

beforeEach(async () => {
  resetStoreForTests()
  await initStore(new MemoryRowStore())
  await addBook({ title: 'Идиот', author: 'Фёдор Достоевский' })
})

afterEach(() => {
  while (mounted.length) mounted.pop()?.unmount()
  document.body.innerHTML = ''
  document.documentElement.style.overflow = ''
  document.body.style.overflow = ''
  resetStoreForTests()
})

function options(): HTMLButtonElement[] {
  return [...document.body.querySelectorAll<HTMLButtonElement>('.book-material__option')]
}

describe('BookMaterialPicker', () => {
  it('lists the three materials and marks paper as active by default', async () => {
    await mountPicker()
    expect(document.body.querySelector('.modal__title')?.textContent).toBe('Материал книги')
    expect(document.body.querySelector('.book-material__book')?.textContent).toBe('Идиот')
    expect(
      options().map((option) => option.querySelector('.book-material__name')?.textContent),
    ).toEqual(['Бумажная', 'Гладкая', 'Комикс'])
    expect(
      options().map((option) =>
        option.querySelector('.book-material__description')?.textContent?.trim(),
      ),
    ).toEqual([
      'Матовая, с лёгким зерном',
      'Ровная поверхность без зерна',
      'Полутоновые точки, как в комиксе',
    ])
    expect(options()[0]?.classList.contains('selected')).toBe(true)
    expect(options()[0]?.getAttribute('aria-pressed')).toBe('true')
    expect(options()[0]?.querySelector('.book-material__check')).not.toBeNull()
  })

  it('saves the picked material on this book and closes', async () => {
    const wrapper = await mountPicker()
    options()[2]?.click()
    await flushPromises()

    expect(store.books[0].coverTexture).toBe('comic')
    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(options()[2]?.classList.contains('selected')).toBe(true)
    expect(options()[2]?.getAttribute('aria-pressed')).toBe('true')
  })

  it('marks the stored material active when reopened for a specific book', async () => {
    await addBook({ title: 'Вторая', coverTexture: 'smooth' })
    const second = store.books[1]
    const wrapper = mount(BookMaterialPicker, {
      props: { open: true, book: second },
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    mounted.push(wrapper)
    await flushPromises()

    expect(document.body.querySelector('.book-material__book')?.textContent).toBe('Вторая')
    expect(options()[1]?.classList.contains('selected')).toBe(true)
    expect(options()[0]?.classList.contains('selected')).toBe(false)
    expect(options()[0]?.querySelector('.book-material__check')).toBeNull()
  })
})
