import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { spinePalette, type SpinePalette } from './shelf'

const coverPalette = vi.fn<() => Promise<SpinePalette | null>>()
const peekCoverPalette = vi.fn<() => SpinePalette | null>()

vi.mock('./coverPalette', () => ({
  coverPalette: () => coverPalette(),
  peekCoverPalette: () => peekCoverPalette(),
}))

import { useBookPalette } from './useBookPalette'

const fromCover: SpinePalette = {
  from: 'hsl(145 60% 43%)',
  to: 'hsl(145 60% 35%)',
  ink: 'hsl(145 35% 94%)',
  accent: 'hsl(145 35% 94%)',
}

beforeEach(() => {
  coverPalette.mockReset()
  coverPalette.mockResolvedValue(null)
  peekCoverPalette.mockReset()
  peekCoverPalette.mockReturnValue(null)
})

describe('useBookPalette', () => {
  it('uses the cover-derived palette when there is a cover but no spine photo', async () => {
    coverPalette.mockResolvedValue(fromCover)
    const book = ref({ title: 'Atomic Habits', author: 'James Clear', cover: '/cover.jpg' })
    const palette = useBookPalette(() => book.value)
    await flushPromises()
    expect(coverPalette).toHaveBeenCalledTimes(1)
    expect(palette.value).toEqual(fromCover)
  })

  it('keeps the title palette when there is no cover or a scanned spine exists', async () => {
    coverPalette.mockResolvedValue(fromCover)
    const book = ref<{ title: string; author?: string; cover?: string; spine?: string }>({
      title: 'Идиот',
      author: 'Достоевский',
    })
    const palette = useBookPalette(() => book.value)
    expect(palette.value).toEqual(spinePalette('Идиот|Достоевский'))

    book.value = {
      title: 'Идиот',
      author: 'Достоевский',
      cover: '/cover.jpg',
      spine: '/spine.jpg',
    }
    await flushPromises()
    expect(coverPalette).not.toHaveBeenCalled()
    expect(palette.value).toEqual(spinePalette('Идиот|Достоевский'))
  })
})
