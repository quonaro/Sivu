import { describe, expect, it } from 'vitest'
import {
  bookDims,
  bookSizeFromSpine,
  DEFAULT_BOOK_SIZE,
  MAX_BOOK_SCALE,
  MIN_BOOK_SCALE,
  normalizeBookSize,
  resolveBookSize,
  sizeWithThicknessFromPages,
  thicknessFromPages,
} from './bookSize'

describe('normalizeBookSize', () => {
  it('returns undefined for missing or invalid sizes', () => {
    expect(normalizeBookSize(undefined)).toBeUndefined()
    expect(normalizeBookSize(null)).toBeUndefined()
    expect(normalizeBookSize({ width: 0, height: 200, thickness: 20 })).toBeUndefined()
    expect(normalizeBookSize({ width: 130, height: Number.NaN, thickness: 20 })).toBeUndefined()
  })

  it('rounds and clamps dimensions to sane physical limits', () => {
    expect(normalizeBookSize({ width: 131.6, height: 199.4, thickness: 21.2 })).toEqual({
      width: 132,
      height: 199,
      thickness: 21,
    })
    expect(normalizeBookSize({ width: 1, height: 9999, thickness: 500 })).toEqual({
      width: 60,
      height: 500,
      thickness: 120,
    })
  })
})

describe('resolveBookSize', () => {
  it('falls back to the default trade paperback and returns a clone', () => {
    expect(resolveBookSize()).toEqual(DEFAULT_BOOK_SIZE)
    expect(resolveBookSize()).not.toBe(DEFAULT_BOOK_SIZE)
  })
})

describe('thicknessFromPages', () => {
  it('derives a realistic spine thickness from page count', () => {
    expect(thicknessFromPages(328)).toBe(20)
    expect(thicknessFromPages(96)).toBe(7)
    expect(thicknessFromPages(1225)).toBe(69)
  })

  it('returns undefined for missing or invalid page counts and clamps extremes', () => {
    expect(thicknessFromPages()).toBeUndefined()
    expect(thicknessFromPages(0)).toBeUndefined()
    expect(thicknessFromPages(-10)).toBeUndefined()
    expect(thicknessFromPages(Number.NaN)).toBeUndefined()
    expect(thicknessFromPages(1)).toBe(2)
    expect(thicknessFromPages(100000)).toBe(120)
  })

  it('keeps width and height while swapping in the page-derived thickness', () => {
    expect(sizeWithThicknessFromPages({ width: 178, height: 220, thickness: 30 }, 328)).toEqual({
      width: 178,
      height: 220,
      thickness: 20,
    })
    expect(sizeWithThicknessFromPages(undefined, 328)).toEqual({
      width: DEFAULT_BOOK_SIZE.width,
      height: DEFAULT_BOOK_SIZE.height,
      thickness: 20,
    })
    expect(sizeWithThicknessFromPages({ width: 178, height: 220, thickness: 30 })).toEqual({
      width: 178,
      height: 220,
      thickness: 30,
    })
  })
})

describe('bookSizeFromSpine', () => {
  it('turns the spine photo aspect into a matching physical thickness', () => {
    // A 55 x 530 px spine photo: ~10.4% thickness on the default trim height.
    const size = bookSizeFromSpine(55 / 530)
    expect(size.width).toBe(DEFAULT_BOOK_SIZE.width)
    expect(size.height).toBe(DEFAULT_BOOK_SIZE.height)
    expect(size.thickness).toBe(21)
    const dims = bookDims(size)
    expect(dims.depth / dims.height).toBeCloseTo(55 / 530, 2)
  })

  it('clamps degenerate or extreme aspects to valid book thickness', () => {
    expect(bookSizeFromSpine(0).thickness).toBe(DEFAULT_BOOK_SIZE.thickness)
    expect(bookSizeFromSpine(Number.NaN).thickness).toBe(DEFAULT_BOOK_SIZE.thickness)
    expect(bookSizeFromSpine(0.001).thickness).toBe(2)
    expect(bookSizeFromSpine(5).thickness).toBe(120)
  })
})

describe('bookDims', () => {
  it('matches the legacy default mesh proportions', () => {
    const dims = bookDims()
    expect(dims.width).toBeCloseTo(0.66)
    expect(dims.height).toBeCloseTo(1)
    expect(dims.depth).toBeCloseTo(0.18)
  })

  it('maps physical aspect ratios and size to world units', () => {
    const square = bookDims({ width: 200, height: 200, thickness: 50 })
    expect(square.width).toBeCloseTo(square.height)
    expect(square.depth / square.height).toBeCloseTo(0.25)

    const tall = bookDims({ width: 110, height: 220, thickness: 22 })
    expect(tall.width / tall.height).toBeCloseTo(0.5)
    expect(tall.height).toBeGreaterThan(bookDims().height)
  })

  it('clamps scale extremes so the preview still fits the camera', () => {
    expect(bookDims({ width: 120, height: 100, thickness: 10 }).height).toBeCloseTo(MIN_BOOK_SCALE)
    expect(bookDims({ width: 300, height: 500, thickness: 80 }).height).toBeCloseTo(MAX_BOOK_SCALE)
  })
})
