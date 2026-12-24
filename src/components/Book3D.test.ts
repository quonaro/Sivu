import { flushPromises, mount } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { i18n } from '../i18n'
import Book3D from './Book3D.vue'

const mocks = vi.hoisted(() => ({
  instances: [] as Array<{
    setBook: ReturnType<typeof vi.fn>
    start: ReturnType<typeof vi.fn>
    dispose: ReturnType<typeof vi.fn>
    events: {
      onPickCover?: (side: 'front' | 'back') => void
      onPickSpine?: () => void
    }
    quality: { render: string; cover: string }
  }>,
  throwOnConstruct: false,
}))

vi.mock('../three/bookScene', () => {
  class FakeBookScene {
    setBook = vi.fn(async () => undefined)
    start = vi.fn()
    dispose = vi.fn()
    events: {
      onPickCover?: (side: 'front' | 'back') => void
      onPickSpine?: () => void
    }
    quality: { render: string; cover: string }
    constructor(
      _canvas: HTMLCanvasElement,
      events: {
        onPickCover?: (side: 'front' | 'back') => void
        onPickSpine?: () => void
      },
      quality: { render: string; cover: string },
    ) {
      if (mocks.throwOnConstruct) throw new Error('webgl unavailable')
      this.events = events
      this.quality = quality
      mocks.instances.push(this as unknown as (typeof mocks.instances)[number])
    }
  }
  return { BookScene: FakeBookScene }
})

function mountBook(props: Record<string, unknown> = {}) {
  return mount(Book3D, {
    props: {
      spine: 'data:spine',
      title: 'Идиот',
      author: 'Достоевский',
      renderQuality: 'medium',
      coverQuality: 'medium',
      ...props,
    },
    global: { plugins: [i18n] },
    attachTo: document.body,
  })
}

async function settle() {
  await flushPromises()
  await nextTick()
  await flushPromises()
}

beforeEach(() => {
  mocks.instances.length = 0
  mocks.throwOnConstruct = false
  document.body.innerHTML = ''
})

describe('Book3D', () => {
  it('keeps the preview box a fixed height in every view and context', () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    const root = css.match(/^\.book3d\s*\{[^}]*\}/m)?.[0] ?? ''
    expect(root).toMatch(/height:\s*300px/)
    expect(root).not.toContain('dvh')
    expect(css).not.toMatch(/\.sheet__book3d \.book3d\s*\{[^}]*[;\s]height:/)
    expect(css).not.toMatch(/\.scan__confirm-modal \.scan__book3d\s*\{[^}]*[;\s]height:/)
  })

  it('creates the scene with quality tiers, passes the book art and wires callbacks', async () => {
    const wrapper = mountBook({ renderQuality: 'high', coverQuality: 'low' })
    await settle()
    expect(mocks.instances).toHaveLength(0)

    await wrapper.findAll('.book3d__tab')[0].trigger('click')
    await settle()

    expect(mocks.instances).toHaveLength(1)
    const scene = mocks.instances[0]
    expect(scene.quality).toEqual({ render: 'high', cover: 'low' })
    expect(scene.start).toHaveBeenCalled()
    expect(scene.setBook).toHaveBeenCalledWith({
      spine: 'data:spine',
      cover: undefined,
      coverBack: undefined,
      title: 'Идиот',
      author: 'Достоевский',
      size: undefined,
      coverTexture: 'paper',
      pageColor: 'cream',
    })
    expect(wrapper.find('.book3d__gl').exists()).toBe(true)
    expect(wrapper.find('.book-photo-hint').exists()).toBe(false)
    expect(wrapper.find('.book3d__cover-actions').exists()).toBe(false)
    expect(wrapper.find('.book3d__hint').exists()).toBe(false)
    expect(wrapper.find('.book3d__reset').exists()).toBe(false)

    scene.events.onPickCover?.('back')
    scene.events.onPickSpine?.()
    expect(wrapper.emitted('pickCover')).toEqual([['back']])
    expect(wrapper.emitted('pickSpine')).toEqual([[]])

    wrapper.unmount()
    expect(scene.dispose).toHaveBeenCalled()
  })

  it('pushes updated photos to the scene and rebuilds on quality changes', async () => {
    const wrapper = mountBook()
    await settle()
    await wrapper.findAll('.book3d__tab')[0].trigger('click')
    await settle()
    const first = mocks.instances[0]

    await wrapper.setProps({ cover: 'data:front', coverBack: 'data:back' })
    await nextTick()
    expect(first.setBook).toHaveBeenLastCalledWith({
      spine: 'data:spine',
      cover: 'data:front',
      coverBack: 'data:back',
      title: 'Идиот',
      author: 'Достоевский',
      size: undefined,
      coverTexture: 'paper',
      pageColor: 'cream',
    })

    await wrapper.setProps({ coverQuality: 'ultra' })
    await settle()
    expect(first.dispose).toHaveBeenCalled()
    expect(mocks.instances).toHaveLength(2)
    expect(mocks.instances[1].quality).toEqual({ render: 'medium', cover: 'ultra' })
    wrapper.unmount()
  })

  it('passes physical size to the scene and forwards size changes', async () => {
    const size = { width: 200, height: 200, thickness: 40 }
    const wrapper = mountBook({ size })
    await settle()
    await wrapper.findAll('.book3d__tab')[0].trigger('click')
    await settle()

    const scene = mocks.instances[0]
    expect(scene.setBook).toHaveBeenCalledWith(expect.objectContaining({ size }))

    const next = { width: 110, height: 200, thickness: 12 }
    await wrapper.setProps({ size: next })
    await nextTick()
    expect(scene.setBook).toHaveBeenLastCalledWith(expect.objectContaining({ size: next }))
    wrapper.unmount()
  })

  it('falls back to a flat book when WebGL cannot start', async () => {
    mocks.throwOnConstruct = true
    const wrapper = mountBook({ cover: 'data:front', coverBack: 'data:back' })
    await settle()
    await wrapper.findAll('.book3d__tab')[0].trigger('click')
    await settle()

    expect(wrapper.find('.book3d__fallback').exists()).toBe(true)
    expect(wrapper.find('.book3d__gl').exists()).toBe(false)
    expect(wrapper.find('.book3d__fallback-cover img').attributes('src')).toBe('data:front')
    expect(wrapper.find('.book-photo-hint').exists()).toBe(false)
    wrapper.unmount()
  })

  it('opens on the UV unwrap and switches between it and the 3D view', async () => {
    const wrapper = mountBook()
    await settle()

    expect(wrapper.find('.book3d__tabs').exists()).toBe(true)
    expect(wrapper.find('.book3d__tab--active').text()).toBe('UV')
    expect(wrapper.find('.book3d__uv').exists()).toBe(true)
    expect(mocks.instances).toHaveLength(0)

    const sheet = wrapper.find('.book3d__uv-sheet')
    expect(sheet.attributes('style')).toContain('--uv-cols: 132fr 36fr 132fr')
    expect(wrapper.find('[data-face="front"]').text()).toContain('Идиот')
    expect(wrapper.find('[data-face="front"]').text()).toContain('Достоевский')
    expect(wrapper.find('[data-face="spine"] img').attributes('src')).toBe('data:spine')
    expect(wrapper.find('[data-face="back"]').exists()).toBe(true)

    await wrapper.find('[data-face="front"]').trigger('click')
    await wrapper.find('[data-face="back"]').trigger('click')
    await wrapper.find('[data-face="spine"]').trigger('click')
    expect(wrapper.emitted('pickCover')).toEqual([['front'], ['back']])
    expect(wrapper.emitted('pickSpine')).toEqual([[]])

    await wrapper.findAll('.book3d__tab')[0].trigger('click')
    await settle()
    expect(wrapper.find('.book3d__uv').exists()).toBe(false)
    expect(wrapper.find('.book3d__tab--active').text()).toBe('3D')
    expect(mocks.instances).toHaveLength(1)
    const scene = mocks.instances[0]

    await wrapper.findAll('.book3d__tab')[1].trigger('click')
    expect(wrapper.find('.book3d__tab--active').text()).toBe('UV')
    expect(wrapper.find('.book3d__uv').exists()).toBe(true)
    expect(scene.dispose).toHaveBeenCalled()
    wrapper.unmount()
  })

  it('shows the scanned spine, front and back photos in the UV unwrap', async () => {
    const wrapper = mountBook({
      cover: 'data:front',
      coverBack: 'data:back',
      size: { width: 200, height: 200, thickness: 40 },
    })
    await settle()

    expect(wrapper.find('[data-face="front"] img').attributes('src')).toBe('data:front')
    expect(wrapper.find('[data-face="spine"] img').attributes('src')).toBe('data:spine')
    expect(wrapper.find('[data-face="spine"]').attributes('aria-label')).toBe(
      i18n.global.t('scan.changeSpine'),
    )
    expect(wrapper.find('[data-face="back"] img').attributes('src')).toBe('data:back')
    expect(wrapper.find('.book3d__uv-sheet').attributes('style')).toContain(
      '--uv-cols: 200fr 40fr 200fr',
    )
    wrapper.unmount()
  })

  it('overlays the selected cover material on every face, including photos', async () => {
    const wrapper = mountBook({
      coverTexture: 'comic',
      cover: 'data:front',
      coverBack: 'data:back',
    })
    await settle()

    expect(wrapper.find('[data-face="front"]').classes()).toContain('material-comic')
    expect(wrapper.find('[data-face="spine"]').classes()).toContain('material-comic')
    expect(wrapper.find('[data-face="back"]').classes()).toContain('material-comic')

    await wrapper.setProps({ coverTexture: 'paper' })
    await nextTick()
    expect(wrapper.find('[data-face="front"]').classes()).toContain('material-paper')
    expect(wrapper.find('[data-face="back"]').classes()).toContain('material-paper')
    wrapper.unmount()
  })

  it('passes the selected material to the 3D scene and pushes updates', async () => {
    const wrapper = mountBook({ coverTexture: 'smooth' })
    await settle()
    await wrapper.findAll('.book3d__tab')[0].trigger('click')
    await settle()
    const scene = mocks.instances[0]
    expect(scene.setBook).toHaveBeenLastCalledWith(
      expect.objectContaining({ coverTexture: 'smooth' }),
    )

    await wrapper.setProps({ coverTexture: 'paper' })
    await nextTick()
    expect(scene.setBook).toHaveBeenLastCalledWith(
      expect.objectContaining({ coverTexture: 'paper' }),
    )
    wrapper.unmount()
  })

  it('passes the selected page color to the 3D scene and pushes updates', async () => {
    const wrapper = mountBook({ pageColor: 'aged' })
    await settle()
    await wrapper.findAll('.book3d__tab')[0].trigger('click')
    await settle()
    const scene = mocks.instances[0]
    expect(scene.setBook).toHaveBeenLastCalledWith(expect.objectContaining({ pageColor: 'aged' }))

    await wrapper.setProps({ pageColor: 'black' })
    await nextTick()
    expect(scene.setBook).toHaveBeenLastCalledWith(expect.objectContaining({ pageColor: 'black' }))
    wrapper.unmount()
  })
})
