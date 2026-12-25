import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { coverFor } from '../art'
import { i18n } from '../i18n'
import type { RowStore } from '../persistence'
import { addBook, initStore, resetStoreForTests, setProgress, store, updateBook } from '../store'
import BookContextMenu from './BookContextMenu.vue'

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

const mounted: Array<ReturnType<typeof mount>> = []

async function mountMenu() {
  const wrapper = mount(BookContextMenu, {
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
  await addBook({ title: 'Идиот', author: 'Фёдор Достоевский', pages: 200 })
})

afterEach(() => {
  while (mounted.length) mounted.pop()?.unmount()
  document.body.innerHTML = ''
  document.documentElement.style.overflow = ''
  document.body.style.overflow = ''
  resetStoreForTests()
})

function menuItem(label: string): HTMLButtonElement {
  const item = [...document.body.querySelectorAll<HTMLButtonElement>('.context-menu__item')].find(
    (button) => button.textContent?.includes(label),
  )
  if (!item) throw new Error(`Expected menu item "${label}"`)
  return item
}

describe('BookContextMenu', () => {
  it('shows the book cover, title, author, progress and status choices', async () => {
    await mountMenu()
    expect(document.body.querySelector('.context-menu__title')?.textContent).toBe('Идиот')
    expect(document.body.querySelector('.context-menu__author')?.textContent).toBe(
      'Фёдор Достоевский',
    )
    expect(document.body.querySelector('.sheet__preview img')).not.toBeNull()
    const progress = document.body.querySelector<HTMLElement>('.sheet__progress')
    expect(progress?.getAttribute('role')).toBe('progressbar')
    expect(progress?.getAttribute('aria-valuenow')).toBe('0')
    expect(progress?.textContent).toContain('0%')

    expect(menuItem('Подробнее').textContent).toContain('Подробнее')
    expect(menuItem('Цитаты и заметки').textContent).toContain('Цитаты и заметки')
    const statuses = [
      ...document.body.querySelectorAll<HTMLButtonElement>('.context-menu__statuses button'),
    ]
    expect(statuses.map((button) => button.textContent?.trim())).toEqual([
      'Хочу прочитать',
      'Читаю',
      'Прочитано',
    ])
    expect(statuses.every((button) => button.querySelector('svg.icon'))).toBe(true)
    expect(statuses[0].classList.contains('active')).toBe(true)
    expect(statuses[0].getAttribute('aria-pressed')).toBe('true')
    expect(menuItem('Удалить книгу').classList.contains('context-menu__item--danger')).toBe(true)
  })

  it('prefers the cover over the spine in the preview thumbnail', async () => {
    await updateBook(store.books[0].id, { cover: '/scan/cover.webp', spine: '/scan/spine.webp' })
    await mountMenu()
    const img = document.body.querySelector('.sheet__preview img')
    expect(img?.getAttribute('src')).toBe('/scan/cover.webp')
  })

  it('shows the generated cover instead of cropping the spine when there is no cover', async () => {
    await updateBook(store.books[0].id, { spine: '/scan/spine.webp' })
    await mountMenu()
    const img = document.body.querySelector('.sheet__preview img')
    expect(img?.getAttribute('src')).toBe(coverFor(store.books[0].id))
  })

  it('fills the progress bar from the reading progress', async () => {
    await setProgress(store.books[0].id, 50)
    await mountMenu()
    const progress = document.body.querySelector<HTMLElement>('.sheet__progress')
    expect(progress?.getAttribute('aria-valuenow')).toBe('25')
    expect(progress?.textContent).toContain('25%')
    const fill = document.body.querySelector<HTMLElement>('.sheet__progress-fill')
    expect(fill?.style.width).toBe('25%')
    const reading = document.body.querySelector<HTMLButtonElement>(
      '.context-menu__statuses button.active',
    )
    expect(reading?.textContent?.trim()).toBe('Читаю')
  })

  it('emits openBook from the open action', async () => {
    const wrapper = await mountMenu()
    menuItem('Подробнее').click()
    await flushPromises()
    expect(wrapper.emitted('openBook')?.[0]?.[0]).toMatchObject({ id: store.books[0].id })
  })

  it('emits openQuotes from the quotes action', async () => {
    const wrapper = await mountMenu()
    menuItem('Цитаты и заметки').click()
    await flushPromises()
    expect(wrapper.emitted('openQuotes')?.[0]?.[0]).toMatchObject({ id: store.books[0].id })
  })

  it('changes the status without closing the menu', async () => {
    const wrapper = await mountMenu()
    const reading = [
      ...document.body.querySelectorAll<HTMLButtonElement>('.context-menu__statuses button'),
    ].find((button) => button.textContent?.includes('Читаю'))
    if (!reading) throw new Error('Expected reading status button')
    reading.click()
    await flushPromises()
    expect(store.books[0].status).toBe('reading')
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(document.body.querySelector('.context-menu__title')?.textContent).toBe('Идиот')
    const active = document.body.querySelector<HTMLButtonElement>(
      '.context-menu__statuses button.active',
    )
    expect(active?.textContent?.trim()).toBe('Читаю')
  })

  it('shows the material action with its current value and opens the picker', async () => {
    await mountMenu()
    const action = menuItem('Материал книги')
    expect(action.textContent).toContain('Бумажная')
    expect(action.querySelector('svg.icon')).not.toBeNull()

    action.click()
    await flushPromises()
    const options = [...document.body.querySelectorAll<HTMLButtonElement>('.book-material__option')]
    expect(options).toHaveLength(3)
    options[2]?.click()
    await flushPromises()

    expect(store.books[0].coverTexture).toBe('comic')
    expect(menuItem('Материал книги').textContent).toContain('Комикс')
    expect(document.body.querySelector('.context-menu__title')?.textContent).toBe('Идиот')
  })

  it('shows the page color action with its current value and opens the picker', async () => {
    await mountMenu()
    const action = menuItem('Цвет страниц')
    expect(action.textContent).toContain('Кремовые')
    expect(action.querySelector('svg.icon')).not.toBeNull()

    action.click()
    await flushPromises()
    const options = [
      ...document.body.querySelectorAll<HTMLButtonElement>('button.book-pages__option'),
    ]
    expect(options).toHaveLength(5)
    options[2]?.click()
    await flushPromises()

    expect(store.books[0].pageColor).toBe('aged')
    expect(menuItem('Цвет страниц').textContent).toContain('Пожелтевшие')
    expect(document.body.querySelector('.context-menu__title')?.textContent).toBe('Идиот')
  })

  it('stretches the actions divider across the full modal width', async () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    const rule = css.match(/\.context-menu__actions \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(rule).toContain('margin-inline: -18px')
    expect(rule).toContain('padding: 8px 18px 0')
    expect(rule).toContain('border-top: 1px solid var(--line)')
  })

  it('asks for a second tap before deleting the book', async () => {
    const wrapper = await mountMenu()
    const id = store.books[0].id
    menuItem('Удалить книгу').click()
    await flushPromises()
    expect(store.books.some((book) => book.id === id)).toBe(true)
    expect(menuItem('Точно удалить?')).toBeTruthy()
    expect(wrapper.emitted('close')).toBeUndefined()

    menuItem('Точно удалить?').click()
    await flushPromises()
    expect(store.books.some((book) => book.id === id)).toBe(false)
    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})
