import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Book } from '../types'
import BookSpine from './BookSpine.vue'

const peekCoverStrip = vi.fn()
const loadCoverStrip = vi.fn()

vi.mock('../shelfCover', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../shelfCover')>()
  return {
    ...actual,
    peekCoverStrip: (...args: unknown[]) => peekCoverStrip(...args),
    loadCoverStrip: (...args: unknown[]) => loadCoverStrip(...args),
  }
})

beforeEach(() => {
  peekCoverStrip.mockReset()
  peekCoverStrip.mockReturnValue(null)
  loadCoverStrip.mockReset()
  loadCoverStrip.mockResolvedValue(null)
})

function book(patch: Partial<Book> = {}): Book {
  return {
    id: 'b1',
    title: 'Идиот',
    author: 'Фёдор Достоевский',
    status: 'want',
    createdAt: 1,
    updatedAt: 1,
    ...patch,
  }
}

describe('BookSpine', () => {
  it('renders a standing 3D book sized from the physical dimensions', () => {
    const wrapper = mount(BookSpine, {
      props: {
        book: book({ size: { width: 200, height: 200, thickness: 40 }, pages: 600 }),
      },
    })
    const style = wrapper.find('.book').attributes('style')
    // Uniform physical scale: height = 200 mm * 0.9 = 180 px,
    // spine width = 180 * 40 / 200 = 36 px, cover depth = 180 px.
    expect(style).toContain('width: 36px')
    expect(style).toContain('height: 180px')
    expect(style).toContain('--book-cover-w: 180px')
    // Each face carries its fixed-camera 2D projection matrix, and the shadow
    // pseudo-element uses the projected visual bounds.
    expect(style).toContain('--book-spine-m: ')
    expect(style).toContain('--book-cover-m: ')
    expect(style).toContain('--book-pages-m: ')
    expect(style).toContain('--book-spine-m3d: ')
    expect(style).toContain('--book-cover-m3d: ')
    expect(style).toContain('--book-pages-m3d: ')
    expect(style).toMatch(/--book-shift-x: \d+\.\d+px/)
    expect(style).toMatch(/--book-shadow-left: -?\d+\.\d+px/)
    expect(style).toMatch(/--book-shadow-right: -?\d+\.\d+px/)
    expect(wrapper.find('.book__spine').exists()).toBe(true)
    expect(wrapper.find('.book__cover').exists()).toBe(true)
    expect(wrapper.find('.book__pages').exists()).toBe(true)
  })

  it('scales the whole book box on wide screens', () => {
    const wrapper = mount(BookSpine, {
      props: {
        book: book({ size: { width: 200, height: 200, thickness: 40 }, pages: 600 }),
        scale: 1.5,
      },
    })
    const style = wrapper.find('.book').attributes('style')
    expect(style).toContain('width: 54px')
    expect(style).toContain('height: 270px')
    expect(style).toContain('--book-cover-w: 270px')
    expect(style).toContain('--book-scale: 1.5')
  })

  it('shows the generated title spine and a generated front cover when no photos exist', () => {
    const wrapper = mount(BookSpine, {
      props: { book: book() },
    })
    expect(wrapper.find('.book__spine-img').exists()).toBe(false)
    expect(wrapper.find('.book__spine-title').text()).toBe('Идиот')
    expect(wrapper.find('.book__spine-author').text()).toBe('Фёдор Достоевский')
    expect(wrapper.find('.book__cover-img').exists()).toBe(false)
    expect(wrapper.find('.book__cover-title').text()).toBe('Идиот')
  })

  it('shows the downloaded cover on the side and a generated spine without a spine photo', () => {
    const wrapper = mount(BookSpine, {
      props: { book: book({ cover: '/demo/covers/01.webp' }) },
    })
    expect(wrapper.find('.book__cover-img').attributes('src')).toBe('/demo/covers/01.webp')
    expect(wrapper.find('.book__cover-img').classes()).not.toContain('book__cover-img--strip')
    expect(wrapper.find('.book__spine-img').exists()).toBe(false)
    expect(wrapper.find('.book__spine-title').text()).toBe('Идиот')
  })

  it('uses the scanned spine photo on the visible spine face', () => {
    const wrapper = mount(BookSpine, {
      props: {
        book: book({ spine: '/scan/spine.jpg', cover: '/demo/cover.webp' }),
      },
    })
    expect(wrapper.find('.book__spine-img').attributes('src')).toBe('/scan/spine.jpg')
    expect(wrapper.find('.book__cover-img').attributes('src')).toBe('/demo/cover.webp')
  })

  it('swaps the cover for its anisotropically prefiltered strip', async () => {
    loadCoverStrip.mockResolvedValue('data:image/png;base64,strip')
    const wrapper = mount(BookSpine, {
      props: { book: book({ cover: '/demo/cover.webp' }) },
    })
    await flushPromises()
    const img = wrapper.find('.book__cover-img')
    expect(img.attributes('src')).toBe('data:image/png;base64,strip')
    // The strip is oversampled across its width, so it must stretch (not crop)
    // to fill the projected cover face.
    expect(img.classes()).toContain('book__cover-img--strip')
    // Shelf turn angle and the component's cover box (default 132x200 book:
    // height 180 px, cover depth 180 * 132 / 200 = 118.8 px).
    expect(loadCoverStrip).toHaveBeenCalledWith(
      '/demo/cover.webp',
      { width: 118.8, height: 180 },
      expect.any(Number),
      expect.any(Number),
    )
  })

  it('uses the cached strip synchronously for shelf copies and the drag ghost', async () => {
    const cached = 'data:image/png;base64,cached-strip'
    peekCoverStrip.mockReturnValue(cached)
    const shelf = mount(BookSpine, {
      props: { book: book({ cover: '/demo/cover.webp' }) },
    })
    const ghost = mount(BookSpine, {
      props: { book: book({ cover: '/demo/cover.webp' }), floating: true },
    })
    await flushPromises()
    expect(shelf.find('.book__cover-img').attributes('src')).toBe(cached)
    expect(ghost.find('.book__cover-img').attributes('src')).toBe(cached)
    expect(shelf.find('.book__cover-img').classes()).toContain('book__cover-img--strip')
    expect(ghost.find('.book__cover-img').classes()).toContain('book__cover-img--strip')
    expect(loadCoverStrip).not.toHaveBeenCalled()
  })

  it('deduplicates the strip parameters between shelf and floating views', async () => {
    loadCoverStrip.mockResolvedValue('data:image/png;base64,strip')
    await flushPromises()
    const a = { book: book({ cover: '/demo/cover.webp' }) }
    mount(BookSpine, { props: a })
    mount(BookSpine, { props: { ...a, floating: true } })
    await flushPromises()
    expect(loadCoverStrip).toHaveBeenCalledTimes(2)
    expect(loadCoverStrip.mock.calls[0]).toEqual(loadCoverStrip.mock.calls[1])
  })

  it('paints the page block with the book page color and falls back to cream', () => {
    const aged = mount(BookSpine, {
      props: { book: book({ pageColor: 'aged' }) },
    })
    const agedStyle = aged.find('.book').attributes('style')
    expect(agedStyle).toContain('--page-edge: #b99c60')
    expect(agedStyle).toContain('--page-light: #eedcb0')
    expect(agedStyle).toContain('--page-mid: #dbc48d')

    const fallback = mount(BookSpine, { props: { book: book() } })
    const fallbackStyle = fallback.find('.book').attributes('style')
    expect(fallbackStyle).toContain('--page-edge: #cbbd9f')
    expect(fallbackStyle).toContain('--page-light: #ecdfc8')

    const custom = mount(BookSpine, {
      props: { book: book({ pageColor: '#3b82f6' }) },
    })
    const customStyle = custom.find('.book').attributes('style')
    expect(customStyle).toContain('--page-light: #5e99f8')
    expect(customStyle).toContain('--page-mid: #3b82f6')
  })

  it('paints the shelf page block from the page color CSS variables', () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    const rule = css.match(/\.book \.book__pages \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(rule).toContain('var(--page-dark,')
    expect(rule).toContain('var(--page-light,')
    expect(rule).toContain('var(--page-mid,')
    expect(rule).toContain('var(--page-edge,')
    expect(rule).toContain('var(--page-shade,')
    // Smooth block: ruled sheet lines read as cracks/micro-gaps at shelf scale.
    expect(rule).not.toContain('repeating-linear-gradient')
    expect(rule).not.toContain('--page-line')
    // The page face uses the exact perspective matrix so it neither gaps nor overhangs.
    expect(rule).toContain('transform: matrix3d(var(--book-pages-m3d,')
  })

  it('keeps shelf book corners square and unscaled', () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    const radius = (selector: string): string => {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const rule = css.match(new RegExp(`${escaped} \\{[\\s\\S]*?\\n\\}`))?.[0] ?? ''
      return rule.match(/border-radius:\s*([^;]+);/)?.[1].trim() ?? ''
    }
    const spine = radius('.book__spine')
    const cover = radius('.book .book__cover')
    const pages = radius('.book .book__pages')
    const floatingSpine = radius('.book.book--floating .book__spine')
    expect(spine).toBe('0')
    expect(cover).toBe('0')
    expect(pages).toBe('0')
    expect(floatingSpine).toBe('0')
    expect([spine, cover, pages, floatingSpine].join(' ')).not.toContain('--book-scale')
  })

  it('overlays the selected cover material on generated and photo faces alike', () => {
    const generated = mount(BookSpine, {
      props: { book: book({ coverTexture: 'comic' }) },
    })
    expect(generated.find('.book__spine').classes()).toContain('material-comic')
    expect(generated.find('.book__cover').classes()).toContain('material-comic')

    const defaultMaterial = mount(BookSpine, { props: { book: book() } })
    expect(defaultMaterial.find('.book__spine').classes()).toContain('material-paper')

    const photographed = mount(BookSpine, {
      props: {
        book: book({ cover: '/demo/cover.webp', spine: '/scan/spine.jpg', coverTexture: 'paper' }),
      },
    })
    expect(photographed.find('.book__spine').classes()).toContain('material-paper')
    expect(photographed.find('.book__cover').classes()).toContain('material-paper')

    const coverOnly = mount(BookSpine, {
      props: { book: book({ cover: '/demo/cover.webp', coverTexture: 'smooth' }) },
    })
    expect(coverOnly.find('.book__spine').classes()).toContain('material-smooth')
    expect(coverOnly.find('.book__cover').classes()).toContain('material-smooth')
  })

  it('shadows shelf books with gradients and keeps drop-shadow for the floating ghost', () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    const rule = (selector: string) =>
      css.match(
        new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{[\\s\\S]*?\\n\\}`),
      )?.[0] ?? ''

    const shelf = rule('.book')
    // Shelf books are flat 2D paint work: no filter per book, no CSS 3D layers.
    expect(shelf).not.toContain('filter:')
    expect(shelf).toContain('touch-action: none')
    expect(shelf).not.toContain('perspective:')
    // Contact + cast shadow on the plank are cheap cached radial gradients.
    expect(rule('.book::before')).toMatch(/radial-gradient\([\s\S]*rgb\(32 16 5 \/ 55%\)/)
    expect(rule('.book::before')).toMatch(/radial-gradient\([\s\S]*rgb\(32 16 5 \/ 24%\)/)
    // Ambient shadow behind the row is a soft gradient, not a box/filter.
    expect(rule('.book')).not.toContain('box-shadow')
    expect(rule('.shelf__books-track::before')).toMatch(
      /radial-gradient\([\s\S]*rgb\(26 13 5 \/ 30%\)/,
    )
    // Lifted/settling books keep their slot as the prepared gap, so the row
    // ambient shadow has to fade out instead of hanging behind the ghost.
    expect(rule('.shelf__books-track--lifting::before')).toContain('opacity: 0')
    // Same when every slot collapses (filter hides all books): a zero-width
    // track would paint its shadow as a tall blob in the middle of the shelf.
    expect(rule('.shelf__books-track--empty::before')).toContain('opacity: 0')

    // Only the single dragged/dropped ghost keeps drop-shadow filters and CSS 3D.
    const floating = rule('.book--floating')
    expect(floating).toContain('filter: var(--book-shadow)')
    expect(floating).toContain('perspective: 820px')
    expect(floating).toMatch(/--book-shadow:[\s\S]*drop-shadow\(14px 22px 18px/)
    expect(floating).toMatch(/--book-shadow-gone:[\s\S]*drop-shadow\(0 0 0 rgb\(20 11 5 \/ 0%\)\)/)
    // The freshly mounted slot ghost animates the shadow out over the drop
    // flight instead of switching the custom property abruptly.
    const shadowDrop = css.match(/@keyframes book-shadow-drop \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(shadowDrop).toContain('filter: var(--book-shadow)')
    expect(shadowDrop).toContain('filter: var(--book-shadow-gone)')
    expect(shadowDrop).toContain('perspective: 1800px')
    expect(shadowDrop).toMatch(/perspective-origin:\s*50% 50%/)
    expect(rule('.drag-ghost--dropping.drag-ghost--flying .book.book--floating')).toContain(
      'animation: book-shadow-drop 0.34s',
    )
    expect(rule('.drag-ghost--dropping .book.book--floating')).not.toContain('--book-shadow:')
  })

  it('paints shelf spine and cover with the exact perspective projection like the drop ghost', () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    const spine = css.match(/\.book__spine \{[\s\S]*?\n\}/)?.[0] ?? ''
    const cover = css.match(/\.book \.book__cover \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(spine).toContain('transform: matrix3d(var(--book-spine-m3d,')
    expect(cover).toContain('transform: matrix3d(var(--book-cover-m3d,')
  })

  it('pitches the lifted drag ghost so the top page block stays visible', () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    // The close 820px perspective with its vanishing point below the book
    // flattens the top face at the old 5deg pitch; 12deg keeps it readable.
    const floatingBody = css.match(/\.book\.book--floating \.book__body \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(floatingBody).toContain('rotateX(-12deg)')
    const lift = css.match(/@keyframes book-lift \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(lift).toContain('rotateX(-12deg)')
    const intoShelf = css.match(/@keyframes book-into-shelf \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(intoShelf).toContain('rotateX(-12deg)')
    expect(floatingBody).not.toContain('rotateX(-5deg)')
  })
})
