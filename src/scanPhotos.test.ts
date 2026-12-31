import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  restoreCover: vi.fn(async (): Promise<string | null> => null),
  restoreSpine: vi.fn(async (): Promise<string | null> => null),
  matchSideTo: vi.fn(async (dataUrl: string, references: string[]) => {
    void references
    return `${dataUrl}:matched`
  }),
}))

vi.mock('./restore', () => ({
  restoreCover: mocks.restoreCover,
  restoreSpine: mocks.restoreSpine,
}))
vi.mock('./harmonize', () => ({ matchSideTo: mocks.matchSideTo }))

import type { Book } from './types'
import { alignReplacement, enhancePhoto } from './scanPhotos'

const book: Book = {
  id: 'b1',
  title: 'Test',
  status: 'want',
  cover: 'cover-url',
  coverBack: 'back-url',
  spine: 'spine-url',
  createdAt: 0,
  updatedAt: 0,
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.restoreCover.mockResolvedValue(null)
  mocks.restoreSpine.mockResolvedValue(null)
})

describe('enhancePhoto', () => {
  it('uses the spine path for spines and the cover path for covers', async () => {
    mocks.restoreSpine.mockResolvedValueOnce('restored-spine')
    mocks.restoreCover.mockResolvedValueOnce('restored-cover')
    expect(await enhancePhoto('spine', 'shot-spine')).toBe('restored-spine')
    expect(mocks.restoreSpine).toHaveBeenCalledWith('shot-spine')
    expect(await enhancePhoto('front', 'shot-front')).toBe('restored-cover')
    expect(mocks.restoreCover).toHaveBeenCalledWith('shot-front')
  })

  it('keeps the classic crop when the model returns null', async () => {
    expect(await enhancePhoto('spine', 'shot')).toBe('shot')
  })
})

describe('alignReplacement', () => {
  it('matches a replaced side against the other stored sides only', async () => {
    expect(await alignReplacement(book, 'front', 'new')).toBe('new:matched')
    expect(mocks.matchSideTo).toHaveBeenLastCalledWith('new', ['back-url', 'spine-url'])
    expect(await alignReplacement(book, 'back', 'new')).toBe('new:matched')
    expect(mocks.matchSideTo).toHaveBeenLastCalledWith('new', ['cover-url', 'spine-url'])
    expect(await alignReplacement(book, 'spine', 'new')).toBe('new:matched')
    expect(mocks.matchSideTo).toHaveBeenLastCalledWith('new', ['cover-url', 'back-url'])
  })

  it('leaves the photo alone when there are no other sides or no book', async () => {
    expect(await alignReplacement(undefined, 'front', 'new')).toBe('new')
    expect(
      await alignReplacement({ ...book, coverBack: undefined, spine: undefined }, 'front', 'new'),
    ).toBe('new')
    expect(mocks.matchSideTo).not.toHaveBeenCalled()
  })
})
