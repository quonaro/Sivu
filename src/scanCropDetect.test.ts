import { beforeEach, describe, expect, it, vi } from 'vitest'

const ocr = vi.hoisted(() => ({
  detectBook: vi.fn(),
  detectSpine: vi.fn(),
  detectSivuBook: vi.fn(),
}))
vi.mock('./ocr', () => ({
  detectBook: ocr.detectBook,
  detectSpine: ocr.detectSpine,
  detectSivuBook: ocr.detectSivuBook,
}))

import { detectForCrop, detectForPhoto } from './scanCropDetect'

const FAKE_SOURCE = {} as CanvasImageSource

beforeEach(() => {
  ocr.detectBook.mockReset()
  ocr.detectSpine.mockReset()
  ocr.detectSivuBook.mockReset()
})

describe('detectForPhoto', () => {
  it('prefers the cover-sized saliency region for the quality profile', async () => {
    ocr.detectBook.mockResolvedValue({ x: 690, y: 650, w: 940, h: 1320, score: 255 })
    ocr.detectSpine.mockResolvedValue({ x: 700, y: 1510, w: 40, h: 420, score: 100 })

    const found = await detectForPhoto('quality', FAKE_SOURCE, 1920, 2560, undefined)

    expect(found).toEqual({ x: 690, y: 650, w: 940, h: 1320, score: 255 })
    expect(ocr.detectBook).toHaveBeenCalledWith(FAKE_SOURCE, 1920, 2560, undefined, 'balanced')
    // The narrow printed-title strip is never allowed to win over the cover.
    expect(ocr.detectSpine).not.toHaveBeenCalled()
  })

  it('falls back to text detection when saliency finds nothing', async () => {
    ocr.detectBook.mockResolvedValue(null)
    ocr.detectSpine.mockResolvedValue({ x: 986, y: 459, w: 217, h: 1988, score: 180 })

    const found = await detectForPhoto('balanced', FAKE_SOURCE, 1920, 2560, undefined)

    expect(found).toEqual({ x: 986, y: 459, w: 217, h: 1988, score: 180 })
  })

  it('rejects a tiny fallback region instead of cropping a single logo', async () => {
    ocr.detectBook.mockResolvedValue({ x: 1248, y: 2234, w: 15, h: 15, score: 255 })
    ocr.detectSpine.mockResolvedValue({ x: 1248, y: 2234, w: 15, h: 15, score: 90 })

    await expect(detectForPhoto('quality', FAKE_SOURCE, 1920, 2560, undefined)).resolves.toBeNull()
  })

  it('returns null when both models find nothing', async () => {
    ocr.detectBook.mockRejectedValue(new Error('model offline'))
    ocr.detectSpine.mockRejectedValue(new Error('model offline'))

    await expect(detectForPhoto('quality', FAKE_SOURCE, 1920, 2560, undefined)).resolves.toBeNull()
  })

  it('uses the Sivu OBB model first in its profile and falls back to saliency', async () => {
    const own = { x: 690, y: 650, w: 940, h: 1320, score: 230 }
    ocr.detectSivuBook.mockResolvedValue(own)
    const found = await detectForPhoto('sivu', FAKE_SOURCE, 1920, 2560, undefined)
    expect(found).toEqual(own)
    expect(ocr.detectSivuBook).toHaveBeenCalledWith(FAKE_SOURCE, 1920, 2560, undefined)
    expect(ocr.detectBook).not.toHaveBeenCalled()

    ocr.detectSivuBook.mockResolvedValue(null)
    ocr.detectBook.mockResolvedValue(own)
    const fallback = await detectForPhoto('sivu', FAKE_SOURCE, 1920, 2560, undefined)
    expect(fallback).toEqual(own)
  })

  it('rejects a tiny Sivu box and falls back instead of cropping a logo', async () => {
    ocr.detectSivuBook.mockResolvedValue({ x: 1248, y: 2234, w: 12, h: 12, score: 240 })
    ocr.detectBook.mockResolvedValue({ x: 690, y: 650, w: 940, h: 1320, score: 255 })
    const found = await detectForPhoto('sivu', FAKE_SOURCE, 1920, 2560, undefined)
    expect(found).toEqual({ x: 690, y: 650, w: 940, h: 1320, score: 255 })
  })
})

describe('detectForCrop', () => {
  const area = { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }

  it('recognizes covers first like cover replacement for quality and speed', async () => {
    const cover = { x: 690, y: 650, w: 940, h: 1320, score: 255 }
    ocr.detectBook.mockResolvedValue(cover)
    ocr.detectSpine.mockResolvedValue({ x: 700, y: 1510, w: 40, h: 420, score: 100 })
    await expect(detectForCrop('quality', FAKE_SOURCE, 1920, 2560, area)).resolves.toEqual(cover)
    expect(ocr.detectBook).toHaveBeenCalledWith(FAKE_SOURCE, 1920, 2560, area, 'balanced')
    expect(ocr.detectSpine).not.toHaveBeenCalled()

    ocr.detectBook.mockReset()
    ocr.detectSpine.mockReset()
    ocr.detectBook.mockResolvedValue(cover)
    await expect(detectForCrop('speed', FAKE_SOURCE, 1920, 2560, area)).resolves.toEqual(cover)
    expect(ocr.detectBook).toHaveBeenCalledWith(FAKE_SOURCE, 1920, 2560, area, 'balanced')
  })

  it('runs the own OBB model first for the Sivu profile', async () => {
    const own = { x: 400, y: 300, w: 200, h: 500, score: 240 }
    ocr.detectSivuBook.mockResolvedValue(own)
    await expect(detectForCrop('sivu', FAKE_SOURCE, 1000, 1200, area)).resolves.toEqual(own)
    expect(ocr.detectSivuBook).toHaveBeenCalledWith(FAKE_SOURCE, 1000, 1200, area)
    expect(ocr.detectBook).not.toHaveBeenCalled()
    expect(ocr.detectSpine).not.toHaveBeenCalled()
  })

  it('falls back to saliency then text when the Sivu model misses or fails', async () => {
    ocr.detectSivuBook.mockRejectedValue(new Error('model offline'))
    ocr.detectBook.mockResolvedValue({ x: 400, y: 300, w: 200, h: 500, score: 255 })
    await expect(detectForCrop('sivu', FAKE_SOURCE, 1000, 1200, area)).resolves.toEqual({
      x: 400,
      y: 300,
      w: 200,
      h: 500,
      score: 255,
    })
    expect(ocr.detectBook).toHaveBeenCalledWith(FAKE_SOURCE, 1000, 1200, area, 'balanced')

    ocr.detectSivuBook.mockResolvedValue(null)
    ocr.detectBook.mockResolvedValue(null)
    ocr.detectSpine.mockResolvedValue({ x: 410, y: 300, w: 80, h: 500, score: 180 })
    await expect(detectForCrop('sivu', FAKE_SOURCE, 1000, 1200, area)).resolves.toEqual({
      x: 410,
      y: 300,
      w: 80,
      h: 500,
      score: 180,
    })
  })
})
