import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '../i18n'
import type { RowStore } from '../persistence'
import { initStore, resetStoreForTests, setCabinetWallpaper, store } from '../store'
import ShelfPicker from './ShelfPicker.vue'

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
  const wrapper = mount(ShelfPicker, {
    props: { open: true },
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
  vi.restoreAllMocks()
})

describe('ShelfPicker wallpapers', () => {
  it('shows built-in wallpaper swatches and saves the selected one', async () => {
    await mountPicker()
    const swatches = document.body.querySelectorAll(
      '.wallpaper-row .wallpaper-swatch:not(.wallpaper-swatch--own):not(.wallpaper-swatch--none)',
    )
    expect(swatches.length).toBeGreaterThanOrEqual(3)
    expect(document.body.querySelector('button[title="Сад"]')).not.toBeNull()

    ;(document.body.querySelector('button[title="Сад"]') as HTMLButtonElement).click()
    await flushPromises()
    expect(store.cabinets[0].wallpaper).toBe('garden')
  })

  it('marks and shows a custom data-URL wallpaper as active', async () => {
    const custom = 'data:image/jpeg;base64,custom-wallpaper'
    await setCabinetWallpaper(store.activeCabinetId, custom)
    await mountPicker()

    const customSwatch = document.body.querySelector('.wallpaper-swatch--custom')
    expect(customSwatch).not.toBeNull()
    expect(customSwatch?.classList.contains('wallpaper-swatch--active')).toBe(true)
    expect((customSwatch as HTMLElement).style.backgroundImage).toContain(custom)
  })

  it('opens the crop dialog after choosing a custom image file', async () => {
    await mountPicker()
    const input = document.body.querySelector('input[type="file"]') as HTMLInputElement
    const file = new File([new Uint8Array([1, 2, 3])], 'wallpaper.png', { type: 'image/png' })
    Object.defineProperty(input, 'files', { value: [file], configurable: true })

    input.dispatchEvent(new Event('change'))
    await vi.waitFor(() => {
      expect(document.body.querySelector('.wallpaper-crop')).not.toBeNull()
    })
    expect(document.body.querySelector('.wallpaper-crop__frame')).not.toBeNull()
  })
})
