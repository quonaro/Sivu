import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { i18n } from '../i18n'
import type { RowStore } from '../persistence'
import { initStore, resetStoreForTests, store } from '../store'
import ShelfWoodPicker from './ShelfWoodPicker.vue'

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
  const wrapper = mount(ShelfWoodPicker, {
    props: { open: true, shelf: store.shelves[0] },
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
})

afterEach(() => {
  while (mounted.length) mounted.pop()?.unmount()
  document.body.innerHTML = ''
  document.documentElement.style.overflow = ''
  document.body.style.overflow = ''
})

describe('ShelfWoodPicker', () => {
  it('lists the finishes and marks oak as active by default', async () => {
    await mountPicker()
    const cards = [...document.body.querySelectorAll<HTMLButtonElement>('.wood-card')]
    expect(cards).toHaveLength(7)
    expect(document.body.querySelector('.modal__title')?.textContent).toBe('Дерево полки')

    const oak = cards.find((card) => card.textContent?.includes('Дуб'))
    expect(oak?.classList.contains('wood-card--active')).toBe(true)
    expect(oak?.getAttribute('aria-selected')).toBe('true')
    expect(oak?.style.getPropertyValue('--plank-wood-mid')).toBe('#dcb37b')
  })

  it('saves the tapped finish and shows it as active', async () => {
    await mountPicker()
    const walnut = [...document.body.querySelectorAll<HTMLButtonElement>('.wood-card')].find(
      (card) => card.textContent?.includes('Орех'),
    )
    expect(walnut).toBeTruthy()

    walnut?.click()
    await flushPromises()

    expect(store.shelves[0].wood).toBe('walnut')
    const active = document.body.querySelector('.wood-card--active')
    expect(active?.textContent).toContain('Орех')
    expect((active as HTMLElement).style.getPropertyValue('--plank-wood-mid')).toBe('#7c5237')
  })

  it('saves any color picked by the user and marks the custom swatch active', async () => {
    await mountPicker()
    const input = document.body.querySelector<HTMLInputElement>('.wood-card__input')
    expect(input).toBeTruthy()
    expect(input?.value).toBe('#dcb37b')

    if (input) {
      input.value = '#3b82f6'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    await flushPromises()

    expect(store.shelves[0].wood).toBe('#3b82f6')
    const custom = document.body.querySelector<HTMLElement>('.wood-card--custom')
    expect(custom?.classList.contains('wood-card--active')).toBe(true)
    expect(custom?.textContent).toContain('Свой цвет')
    expect(custom?.style.getPropertyValue('--plank-wood-mid')).toBe('#3b82f6')
    expect(document.body.querySelectorAll('.wood-card--active')).toHaveLength(1)
  })
})
