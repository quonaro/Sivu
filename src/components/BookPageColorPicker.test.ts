import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { i18n } from '../i18n'
import type { RowStore } from '../persistence'
import { addBook, initStore, resetStoreForTests, store } from '../store'
import BookPageColorPicker from './BookPageColorPicker.vue'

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
  const wrapper = mount(BookPageColorPicker, {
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
  return [...document.body.querySelectorAll<HTMLButtonElement>('button.book-pages__option')]
}

describe('BookPageColorPicker', () => {
  it('lists the page colors and marks cream as active by default', async () => {
    await mountPicker()
    expect(document.body.querySelector('.modal__title')?.textContent).toBe('Цвет страниц')
    expect(document.body.querySelector('.book-pages__book')?.textContent).toBe('Идиот')
    expect(
      options().map((option) => option.querySelector('.book-pages__name')?.textContent),
    ).toEqual(['Белые', 'Кремовые', 'Пожелтевшие', 'Серые', 'Чёрные'])
    expect(
      options().map((option) =>
        option.querySelector('.book-pages__description')?.textContent?.trim(),
      ),
    ).toEqual([
      'Свежая светлая бумага',
      'Тёплый оттенок классической бумаги',
      'Состаренная бумага с золотистым оттенком',
      'Приглушённый серый, как у переработанной бумаги',
      'Тёмный окрашенный срез страниц',
    ])
    expect(options()[1]?.classList.contains('selected')).toBe(true)
    expect(options()[1]?.getAttribute('aria-pressed')).toBe('true')
    expect(options()[1]?.querySelector('.book-pages__check')).not.toBeNull()
    expect(options()[0]?.querySelector('.book-pages__swatch')?.getAttribute('style')).toContain(
      '--page-light: #faf8f2',
    )
  })

  it('saves the picked page color on this book and closes', async () => {
    const wrapper = await mountPicker()
    options()[2]?.click()
    await flushPromises()

    expect(store.books[0].pageColor).toBe('aged')
    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(options()[2]?.classList.contains('selected')).toBe(true)
    expect(options()[2]?.getAttribute('aria-pressed')).toBe('true')
  })

  it('saves any custom color picked by the user and marks the custom swatch active', async () => {
    const wrapper = await mountPicker()
    const input = document.body.querySelector<HTMLInputElement>('.book-pages__input')
    expect(input).toBeTruthy()
    expect(input?.value).toBe('#efe5cf')

    if (input) {
      input.value = '#3b82f6'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    await flushPromises()

    expect(store.books[0].pageColor).toBe('#3b82f6')
    expect(wrapper.emitted('close')).toHaveLength(1)
    const custom = document.body.querySelector<HTMLElement>('.book-pages__option--custom')
    expect(custom?.classList.contains('selected')).toBe(true)
    expect(custom?.textContent).toContain('Свой цвет')
    expect(custom?.textContent).toContain('#3b82f6')
    expect(custom?.style.getPropertyValue('--page-light')).toBe('#5e99f8')
    expect(options().some((option) => option.classList.contains('selected'))).toBe(false)
  })

  it('marks the stored page color active when reopened for a specific book', async () => {
    await addBook({ title: 'Вторая', pageColor: 'black' })
    const second = store.books[1]
    const wrapper = mount(BookPageColorPicker, {
      props: { open: true, book: second },
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    mounted.push(wrapper)
    await flushPromises()

    expect(document.body.querySelector('.book-pages__book')?.textContent).toBe('Вторая')
    expect(options()[4]?.classList.contains('selected')).toBe(true)
    expect(options()[1]?.classList.contains('selected')).toBe(false)
    expect(options()[1]?.querySelector('.book-pages__check')).toBeNull()
  })
})
