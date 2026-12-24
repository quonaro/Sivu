import { describe, expect, it } from 'vitest'
import { bookSizeFromSpine } from '../bookSize'
import { BOOK_D, BOOK_H, BOOK_W, coverRect, faceAspect, faceSize } from './bookTexture'

describe('book face geometry helpers', () => {
  it('uses the physical cover and spine aspects', () => {
    expect(faceAspect('front')).toBeCloseTo(BOOK_W / BOOK_H)
    expect(faceAspect('back')).toBeCloseTo(BOOK_W / BOOK_H)
    expect(faceAspect('spine')).toBeCloseTo(BOOK_D / BOOK_H)
  })

  it('sizes textures from the quality height', () => {
    expect(faceSize('front', 768)).toEqual({
      width: Math.round(768 * (BOOK_W / BOOK_H)),
      height: 768,
    })
    expect(faceSize('spine', 768).width).toBeLessThan(faceSize('front', 768).width)
    expect(faceSize('spine', 1).width).toBeGreaterThanOrEqual(1)
  })

  it('uses custom physical proportions for faces and textures', () => {
    const square = { width: 200, height: 200, thickness: 50 }
    expect(faceAspect('front', square)).toBeCloseTo(1)
    expect(faceAspect('spine', square)).toBeCloseTo(0.25)
    expect(faceSize('front', 500, square)).toEqual({ width: 500, height: 500 })
    expect(faceSize('spine', 500, square)).toEqual({ width: 125, height: 500 })
  })
})

describe('coverRect', () => {
  it('centers an object-fit cover crop', () => {
    // Wide image into a tall target: crop the sides.
    expect(coverRect(2000, 1000, 500, 500)).toEqual({
      sx: 500,
      sy: 0,
      sw: 1000,
      sh: 1000,
    })
    // Tall image into a wide target: crop top and bottom.
    expect(coverRect(1000, 2000, 500, 500)).toEqual({
      sx: 0,
      sy: 500,
      sw: 1000,
      sh: 1000,
    })
  })

  it('keeps an image of matching aspect intact', () => {
    const rect = coverRect(660, 1000, 330, 500)
    expect(rect.sx).toBeCloseTo(0)
    expect(rect.sy).toBeCloseTo(0)
    expect(rect.sw).toBeCloseTo(660)
    expect(rect.sh).toBeCloseTo(1000)
  })

  it('keeps the full spine height once the size matches its photo aspect', () => {
    const face = faceSize('spine', 768, bookSizeFromSpine(82 / 1060))
    const rect = coverRect(82, 1060, face.width, face.height)
    // With the default 36 mm book the cover crop cut ~40% off the height;
    // the aspect-derived size keeps the whole photo (at most a pixel aside).
    expect(rect.sy).toBeCloseTo(0, 0)
    expect(rect.sh).toBeCloseTo(1060, 0)
    expect(rect.sw).toBeGreaterThan(79)
  })

  it('returns an empty rect for a missing image', () => {
    expect(coverRect(0, 0, 100, 100)).toEqual({ sx: 0, sy: 0, sw: 0, sh: 0 })
  })
})
