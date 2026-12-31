import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  enhancePhoto: vi.fn(async (_side: string, dataUrl: string) => dataUrl),
  harmonizeSides: vi.fn(async (sides: Record<string, string | undefined>) => ({ ...sides })),
}))

vi.mock('./scanPhotos', () => ({ enhancePhoto: mocks.enhancePhoto }))
vi.mock('./harmonize', () => ({ harmonizeSides: mocks.harmonizeSides }))

import { enhanceBookPhotos } from './bookPhotos'

beforeEach(() => {
  vi.clearAllMocks()
  mocks.enhancePhoto.mockImplementation(async (_side: string, dataUrl: string) => dataUrl)
  mocks.harmonizeSides.mockImplementation(async (sides) => ({ ...sides }))
})

describe('enhanceBookPhotos', () => {
  it('restores the spine and harmonizes all stored sides', async () => {
    mocks.enhancePhoto.mockResolvedValueOnce('restored-spine')
    mocks.harmonizeSides.mockResolvedValueOnce({
      cover: 'cover-out',
      coverBack: 'back-out',
      spine: 'restored-spine',
    })
    const result = await enhanceBookPhotos({ cover: 'cover', coverBack: 'back', spine: 'spine' })
    expect(mocks.enhancePhoto).toHaveBeenCalledWith('spine', 'spine')
    expect(mocks.harmonizeSides).toHaveBeenCalledWith({
      cover: 'cover',
      coverBack: 'back',
      spine: 'restored-spine',
    })
    expect(result).toEqual({
      cover: 'cover-out',
      coverBack: 'back-out',
      spine: 'restored-spine',
      changed: true,
    })
  })

  it('reports no change when nothing moved', async () => {
    const result = await enhanceBookPhotos({ cover: 'cover', spine: 'spine' })
    expect(result).toEqual({ cover: 'cover', coverBack: undefined, spine: 'spine', changed: false })
  })

  it('skips spine restoration when the book has no spine photo', async () => {
    await enhanceBookPhotos({ cover: 'cover' })
    expect(mocks.enhancePhoto).not.toHaveBeenCalled()
    expect(mocks.harmonizeSides).toHaveBeenCalledWith({
      cover: 'cover',
      coverBack: undefined,
      spine: undefined,
    })
  })
})
