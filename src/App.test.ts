import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from './App.vue'
import { i18n } from './i18n'
import type { RowStore } from './persistence'
import { addCabinet, initStore, resetStoreForTests, setCabinetWallpaper, store } from './store'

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

let mem: MemoryRowStore
const mounted: VueWrapper[] = []

function mountApp(): VueWrapper {
  const wrapper = mount(App, {
    global: { plugins: [i18n] },
    attachTo: document.body,
  })
  mounted.push(wrapper)
  return wrapper
}

beforeEach(async () => {
  resetStoreForTests()
  mem = new MemoryRowStore()
  await initStore(mem)
  store.view = 'library'
})

afterEach(() => {
  while (mounted.length) mounted.pop()?.unmount()
})

describe('App wallpaper backdrop', () => {
  it('paints the active cabinet wallpaper on the app shell in the library view', async () => {
    const custom = 'data:image/jpeg;base64,custom-wallpaper'
    await setCabinetWallpaper(store.activeCabinetId, custom)
    const wrapper = mountApp()

    expect(wrapper.classes()).toContain('app--wallpaper')
    const layer = (wrapper.element as HTMLElement).style.getPropertyValue('--wallpaper-layer')
    expect(layer).toContain(custom)
    expect(layer).not.toContain('linear-gradient(')
  })

  it('hides the backdrop outside the library view', async () => {
    await setCabinetWallpaper(store.activeCabinetId, 'garden')
    const wrapper = mountApp()
    expect(wrapper.classes()).toContain('app--wallpaper')

    store.view = 'stats'
    await nextTick()
    await flushPromises()

    expect(wrapper.classes()).not.toContain('app--wallpaper')
    expect((wrapper.element as HTMLElement).style.getPropertyValue('--wallpaper-layer')).toBe('')
  })

  it('has no wallpaper class without a cabinet wallpaper', async () => {
    const wrapper = mountApp()
    expect(wrapper.classes()).not.toContain('app--wallpaper')
  })

  it('leaves the wallpaper to the cabinet panels in the wide grid', async () => {
    await setCabinetWallpaper(store.activeCabinetId, 'garden')
    const own = Object.getOwnPropertyDescriptor(document.documentElement, 'clientWidth')
    Object.defineProperty(document.documentElement, 'clientWidth', {
      configurable: true,
      value: 1400,
    })
    try {
      const wrapper = mountApp()
      expect(wrapper.classes()).not.toContain('app--wallpaper')
      expect((wrapper.element as HTMLElement).style.getPropertyValue('--wallpaper-layer')).toBe('')
    } finally {
      if (own) Object.defineProperty(document.documentElement, 'clientWidth', own)
      else Reflect.deleteProperty(document.documentElement, 'clientWidth')
    }
  })

  it('updates the backdrop when the active cabinet changes', async () => {
    const second = await addCabinet('Второй шкаф')
    await setCabinetWallpaper(second.id, 'garden')
    const wrapper = mountApp()
    expect(wrapper.classes()).not.toContain('app--wallpaper')

    store.activeCabinetId = second.id
    await nextTick()
    expect(wrapper.classes()).toContain('app--wallpaper')
    expect((wrapper.element as HTMLElement).style.getPropertyValue('--wallpaper-layer')).toContain(
      'url(',
    )
  })
})

describe('App wallpaper CSS', () => {
  const css = readFileSync(resolve('src/style.css'), 'utf8')
  const rule = (selector: string) =>
    css.match(
      new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{[\\s\\S]*?\\n\\}`),
    )?.[0] ?? ''

  it('fixes the backdrop to the viewport on the app stacking context', () => {
    expect(rule('.app')).toContain('isolation: isolate')
    const backdrop = rule('.app--wallpaper::before')
    expect(backdrop).toContain('position: fixed')
    expect(backdrop).toContain('inset: 0')
    expect(backdrop).toContain('z-index: -1')
    expect(backdrop).toContain('background-size: cover')
    expect(backdrop).toContain('background-position: center top')
    expect(backdrop).toContain(
      'background-image: linear-gradient(rgb(24 16 8 / 18%), rgb(24 16 8 / 18%)), var(--wallpaper-layer)',
    )
  })

  it('keeps no wallpaper backdrop inside the translated library view', () => {
    expect(css).not.toMatch(/\.library--wallpaper/)
  })
})
