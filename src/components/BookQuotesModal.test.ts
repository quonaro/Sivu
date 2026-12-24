import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '../i18n'
import type { RowStore } from '../persistence'
import { addBook, addQuote, initStore, resetStoreForTests, store } from '../store'
import BookQuotesModal from './BookQuotesModal.vue'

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

async function mountModal() {
  const wrapper = mount(BookQuotesModal, {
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

describe('BookQuotesModal', () => {
  it('opens a separate modal with the book context and empty state', async () => {
    await mountModal()
    expect(document.body.querySelector('.modal__title')?.textContent).toBe('Цитаты и заметки')
    expect(document.body.querySelector('.quotes__book')?.textContent).toContain('Идиот')
    expect(document.body.querySelector('.quotes__book')?.textContent).toContain('Фёдор Достоевский')
    expect(document.body.querySelector('.quotes__empty')?.textContent).toBe('Пока нет цитат')
  })

  it('adds a quote with a page and removes it', async () => {
    await mountModal()
    const textarea = document.body.querySelector<HTMLTextAreaElement>('.quotes__add textarea')
    const page = document.body.querySelector<HTMLInputElement>('.quotes__row input')
    const add = document.body.querySelector<HTMLButtonElement>('.quotes__row .btn')
    if (!textarea || !page || !add) throw new Error('Expected quote form controls')
    expect(add.disabled).toBe(true)
    expect(add.querySelector('.icon')).not.toBeNull()

    textarea.value = 'Мысль семейная'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    page.value = '12'
    page.dispatchEvent(new Event('input', { bubbles: true }))
    await flushPromises()
    add.click()
    await flushPromises()

    expect(store.quotes).toHaveLength(1)
    expect(store.quotes[0]).toMatchObject({ text: 'Мысль семейная', page: 12 })
    expect(document.body.querySelector('.quotes__item blockquote')?.textContent).toBe(
      'Мысль семейная',
    )
    expect(document.body.querySelector('.quotes__meta')?.textContent).toContain('стр. 12')

    document.body.querySelector<HTMLButtonElement>('.quotes__item .icon-btn')?.click()
    await flushPromises()
    expect(store.quotes).toHaveLength(0)
    expect(document.body.querySelector('.quotes__empty')?.textContent).toBe('Пока нет цитат')
  })

  it('aligns the page input and add button to the right', () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    const rule = css.match(/\.quotes__row \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(rule).toContain('justify-content: flex-end')
    expect(rule).toContain('align-items: center')
    const iconRule = css.match(/\.quotes__row \.icon \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(iconRule).toContain('width: 17px')
    expect(iconRule).toContain('height: 17px')
  })

  it('grows from two to seven rows before enabling scrolling and disables manual resize', async () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    const rule = css.match(/\.quotes__add textarea \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(rule).toContain('resize: none')
    expect(rule).toContain('line-height: 20px')
    expect(rule).toContain('max-height: 162px')

    await mountModal()
    const textarea = document.body.querySelector<HTMLTextAreaElement>('.quotes__add textarea')
    if (!textarea) throw new Error('Expected quote textarea')
    expect(textarea.rows).toBe(2)
    textarea.style.lineHeight = '20px'
    textarea.style.paddingTop = '10px'
    textarea.style.paddingBottom = '10px'
    textarea.style.border = '1px solid #333'
    let scrollHeight = 100
    Object.defineProperty(textarea, 'scrollHeight', {
      configurable: true,
      get: () => scrollHeight,
    })

    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await flushPromises()
    expect(textarea.style.height).toBe('102px')
    expect(textarea.style.overflowY).toBe('hidden')

    scrollHeight = 200
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await flushPromises()
    expect(textarea.style.height).toBe('162px')
    expect(textarea.style.overflowY).toBe('auto')

    scrollHeight = 20
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await flushPromises()
    expect(textarea.style.height).toBe('62px')
    expect(textarea.style.overflowY).toBe('hidden')
  })

  it('shows saved quotes newest first', async () => {
    vi.useFakeTimers()
    try {
      await addQuote(store.books[0].id, 'Первая', 1)
      vi.setSystemTime(Date.now() + 1000)
      await addQuote(store.books[0].id, 'Вторая', 2)
    } finally {
      vi.useRealTimers()
    }
    await mountModal()
    const items = [...document.body.querySelectorAll('.quotes__item blockquote')].map(
      (quote) => quote.textContent,
    )
    expect(items).toEqual(['Вторая', 'Первая'])
  })
})
