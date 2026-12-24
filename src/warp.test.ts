import { describe, expect, it } from 'vitest'
import {
  easeOut,
  homography,
  isConvexQuad,
  lerpQuad,
  project,
  quadArea,
  quadBounds,
  quadSize,
  regionToQuad,
  warpQuad,
  type Quad,
} from './warp'

const square: Quad = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 0, y: 10 },
]

describe('homography', () => {
  it('maps the source corners exactly onto the target corners', () => {
    const quad: Quad = [
      { x: 2, y: 3 },
      { x: 9, y: 1 },
      { x: 11, y: 8 },
      { x: 1, y: 10 },
    ]
    const h = homography(square, quad)
    expect(h).not.toBeNull()
    for (let i = 0; i < 4; i++) {
      const p = project(h as number[], square[i])
      expect(p.x).toBeCloseTo(quad[i].x)
      expect(p.y).toBeCloseTo(quad[i].y)
    }
  })

  it('is the identity for equal quads', () => {
    const h = homography(square, square) as number[]
    const p = project(h, { x: 3, y: 7 })
    expect(p.x).toBeCloseTo(3)
    expect(p.y).toBeCloseTo(7)
  })

  it('rejects a degenerate quad', () => {
    const flat: Quad = [
      { x: 0, y: 0 },
      { x: 5, y: 0 },
      { x: 10, y: 0 },
      { x: 5, y: 0 },
    ]
    expect(homography(square, flat)).toBeNull()
  })
})

describe('quad helpers', () => {
  it('measures area', () => {
    expect(quadArea(square)).toBe(100)
    expect(
      quadArea([
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        { x: 0, y: 0 },
      ]),
    ).toBe(0)
  })

  it('spots crossed corners', () => {
    expect(isConvexQuad(square)).toBe(true)
    const crossed: Quad = [square[0], square[2], square[1], square[3]]
    expect(isConvexQuad(crossed)).toBe(false)
  })

  it('sizes the straightened image from the opposite sides', () => {
    // A 40% x 90% quad of a 1000x1000 photo.
    const quad: Quad = [
      { x: 0.3, y: 0.05 },
      { x: 0.7, y: 0.05 },
      { x: 0.7, y: 0.95 },
      { x: 0.3, y: 0.95 },
    ]
    expect(quadSize(quad, 1000, 1000)).toEqual({ width: 400, height: 900 })
  })

  it('keeps the physical spine aspect on a portrait photo', () => {
    // 8% x 90% spine on a 1080x1920 portrait frame: 86 x 1728 px, aspect 0.05.
    const quad: Quad = [
      { x: 0.46, y: 0.05 },
      { x: 0.54, y: 0.05 },
      { x: 0.54, y: 0.95 },
      { x: 0.46, y: 0.95 },
    ]
    const size = quadSize(quad, 1080, 1920)
    expect(size).toEqual({ width: 80, height: 1600 })
    expect(size.width / size.height).toBeCloseTo(86.4 / 1728, 4)
  })

  it('caps the long side', () => {
    const quad: Quad = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ]
    const size = quadSize(quad, 4000, 4000)
    expect(Math.max(size.width, size.height)).toBe(1600)
    expect(size.width).toBe(size.height)
  })
})

describe('warpQuad', () => {
  // 4x4 image: red on the left half, blue on the right half.
  const width = 4
  const height = 4
  const src = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      src[i] = x < 2 ? 255 : 0
      src[i + 1] = 0
      src[i + 2] = x < 2 ? 0 : 255
      src[i + 3] = 255
    }
  }

  it('keeps the image when the quad is the whole frame', () => {
    const out = warpQuad(
      src,
      width,
      height,
      [
        { x: 0, y: 0 },
        { x: width, y: 0 },
        { x: width, y: height },
        { x: 0, y: height },
      ],
      width,
      height,
    )
    expect(Array.from(out)).toEqual(Array.from(src))
  })

  it('crops when the quad is a sub-rectangle', () => {
    const out = warpQuad(
      src,
      width,
      height,
      [
        { x: 2, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 4 },
        { x: 2, y: 4 },
      ],
      2,
      4,
    )
    // Only the blue half survives.
    for (let i = 0; i < out.length; i += 4) {
      expect(out[i]).toBe(0)
      expect(out[i + 2]).toBe(255)
    }
  })

  it('returns a blank image for a degenerate quad', () => {
    const flat: Quad = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 0 },
      { x: 0, y: 0 },
    ]
    const out = warpQuad(src, width, height, flat, 2, 2)
    expect(out.every((v) => v === 0)).toBe(true)
  })
})

describe('crop animation', () => {
  it('bounds a quad by its axis-aligned rect', () => {
    const quad: Quad = [
      { x: 0.3, y: 0.2 },
      { x: 0.6, y: 0.1 },
      { x: 0.7, y: 0.8 },
      { x: 0.35, y: 0.9 },
    ]
    const bounds = quadBounds(quad)
    expect(bounds.x).toBeCloseTo(0.3)
    expect(bounds.y).toBeCloseTo(0.1)
    expect(bounds.w).toBeCloseTo(0.4)
    expect(bounds.h).toBeCloseTo(0.8)
  })

  it('eases out from 0 to 1', () => {
    expect(easeOut(0)).toBe(0)
    expect(easeOut(1)).toBe(1)
    expect(easeOut(0.5)).toBeCloseTo(0.875)
    expect(easeOut(-1)).toBe(0)
    expect(easeOut(2)).toBe(1)
  })

  it('interpolates every corner', () => {
    const from: Quad = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ]
    const to: Quad = [
      { x: 4, y: 8 },
      { x: 14, y: 8 },
      { x: 14, y: 18 },
      { x: 4, y: 18 },
    ]
    expect(lerpQuad(from, to, 1)).toEqual(to)
    expect(lerpQuad(from, to, 0)).toEqual(from)
    const mid = lerpQuad(from, to, 0.5)
    expect(mid[0].x).toBeCloseTo(3.5)
    expect(mid[2].y).toBeCloseTo(17)
  })

  it('turns a detected region into a crop quad and keeps a valid tilted one', () => {
    expect(regionToQuad({ x: 10, y: 20, w: 30, h: 40 }, 100, 100)).toEqual([
      { x: 0.1, y: 0.2 },
      { x: 0.4, y: 0.2 },
      { x: 0.4, y: 0.6 },
      { x: 0.1, y: 0.6 },
    ])
    const tilted = [
      { x: 10, y: 12 },
      { x: 38, y: 10 },
      { x: 40, y: 58 },
      { x: 12, y: 60 },
    ]
    expect(regionToQuad({ x: 10, y: 10, w: 30, h: 50, quad: tilted }, 100, 100)).toEqual([
      { x: 0.1, y: 0.12 },
      { x: 0.38, y: 0.1 },
      { x: 0.4, y: 0.58 },
      { x: 0.12, y: 0.6 },
    ])
    const selfIntersecting = [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 10, y: 0 },
      { x: 0, y: 10 },
    ]
    expect(
      regionToQuad({ x: 10, y: 20, w: 30, h: 40, quad: selfIntersecting }, 100, 100)[0],
    ).toEqual({ x: 0.1, y: 0.2 })
  })
})
