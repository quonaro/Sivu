import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { Book } from '../types'
import BookFace from './BookFace.vue'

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

describe('BookFace', () => {
  it('renders a face-out 3D book sized to the thumbnail bounds', () => {
    const wrapper = mount(BookFace, {
      props: {
        book: book({ size: { width: 200, height: 200, thickness: 40 }, pages: 600 }),
      },
    })
    const style = wrapper.find('.book-face').attributes('style')
    // Square physical box scaled to 62 px; 40/200 thickness keeps the ratio.
    expect(style).toContain('width: 62px')
    expect(style).toContain('height: 62px')
    expect(style).toContain('--face-d: 12.4px')
    expect(wrapper.find('.book-face__cover').exists()).toBe(true)
    expect(wrapper.find('.book-face__spine').exists()).toBe(true)
    expect(wrapper.find('.book-face__pages--side').exists()).toBe(true)
    expect(wrapper.find('.book-face__pages--top').exists()).toBe(true)
    expect(wrapper.find('.book-face__back').exists()).toBe(true)
  })

  it('draws a generated cover and spine when the book has no photos', () => {
    const wrapper = mount(BookFace, { props: { book: book() } })
    expect(wrapper.find('.book-face__cover img').exists()).toBe(false)
    expect(wrapper.find('.book-face__cover-title').text()).toBe('Идиот')
    expect(wrapper.find('.book-face__cover-author').text()).toBe('Фёдор Достоевский')
    expect(wrapper.find('.book-face__spine img').exists()).toBe(false)
    expect(wrapper.find('.book-face__spine-band').exists()).toBe(true)
  })

  it('shows the book cover photo and the scanned spine', () => {
    const wrapper = mount(BookFace, {
      props: {
        book: book({ cover: '/demo/cover.webp', spine: '/scan/spine.jpg' }),
      },
    })
    expect(wrapper.find('.book-face__cover').classes()).toContain('book-face__cover--photo')
    expect(wrapper.find('.book-face__cover img').attributes('src')).toBe('/demo/cover.webp')
    expect(wrapper.find('.book-face__spine img').attributes('src')).toBe('/scan/spine.jpg')
    expect(wrapper.find('.book-face__cover-title').exists()).toBe(false)
  })

  it('paints the thumbnail page edges with the book page color', () => {
    const wrapper = mount(BookFace, {
      props: { book: book({ pageColor: 'black' }) },
    })
    const style = wrapper.find('.book-face').attributes('style')
    expect(style).toContain('--page-face-light: #4c4842')
    expect(style).toContain('--page-face-mid: #33302c')
    expect(style).toContain('--page-face-dark: #201e1c')

    const fallback = mount(BookFace, { props: { book: book() } })
    expect(fallback.find('.book-face').attributes('style')).toContain('--page-face-light: #f8f1e2')
  })

  it('overlays the selected material on generated cover and spine faces', () => {
    const wrapper = mount(BookFace, {
      props: { book: book({ coverTexture: 'comic' }) },
    })
    expect(wrapper.find('.book-face__cover').classes()).toContain('material-comic')
    expect(wrapper.find('.book-face__spine').classes()).toContain('material-comic')
    expect(wrapper.find('.book-face__back').classes()).toContain('material-comic')

    const defaultMaterial = mount(BookFace, { props: { book: book() } })
    expect(defaultMaterial.find('.book-face__cover').classes()).toContain('material-paper')
  })

  it('overlays the material on photo faces as a translucent texture', () => {
    const wrapper = mount(BookFace, {
      props: {
        book: book({
          cover: '/demo/cover.webp',
          spine: '/scan/spine.jpg',
          coverTexture: 'comic',
        }),
      },
    })
    expect(wrapper.find('.book-face__cover').classes()).toContain('book-face__cover--photo')
    expect(wrapper.find('.book-face__cover').classes()).toContain('material-comic')
    expect(wrapper.find('.book-face__spine').classes()).toContain('material-comic')
    expect(wrapper.find('.book-face__back').classes()).toContain('material-comic')
  })
})
