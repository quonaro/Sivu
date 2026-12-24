import { describe, expect, it } from 'vitest'
import { maskQuad, refineQuad } from './quad'
import type { Quad } from '../warp'

function fillTiltedRect(
  rgba: Uint8Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  halfWidth: number,
  top: number,
  bottom: number,
  slope: number,
  color: [number, number, number],
) {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const center = cx + slope * (y - cy)
      if (y >= top && y <= bottom && Math.abs(x + 0.5 - center) <= halfWidth) {
        const i = (y * width + x) * 4
        rgba[i] = color[0]
        rgba[i + 1] = color[1]
        rgba[i + 2] = color[2]
        rgba[i + 3] = 255
      } else {
        const i = (y * width + x) * 4
        rgba[i] = 50
        rgba[i + 1] = 45
        rgba[i + 2] = 40
        rgba[i + 3] = 255
      }
    }
  }
}

function maskTiltedRect(
  mask: Uint8Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  halfWidth: number,
  top: number,
  bottom: number,
  slope: number,
) {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const center = cx + slope * (y - cy)
      if (y >= top && y <= bottom && Math.abs(x + 0.5 - center) <= halfWidth) {
        mask[y * width + x] = 255
      }
    }
  }
}

describe('maskQuad', () => {
  it('fits a tilted quad to the largest region instead of its bounding box', () => {
    const width = 64
    const height = 80
    const mask = new Uint8Array(width * height)
    maskTiltedRect(mask, width, height, 32, 40, 5, 10, 70, 0.15)
    // A small distractor below the threshold or smaller than the spine.
    maskTiltedRect(mask, width, height, 8, 40, 1, 30, 50, 0)
    const found = maskQuad(mask, width, height)
    expect(found).not.toBeNull()
    const [tl, tr, br, bl] = (found as NonNullable<typeof found>).quad
    const leftAt = (y: number) => 32 + 0.15 * (y - 40) - 5
    const rightAt = (y: number) => 32 + 0.15 * (y - 40) + 5
    expect(Math.abs(tl.x - leftAt(10))).toBeLessThan(1)
    expect(Math.abs(tr.x - rightAt(10))).toBeLessThan(1)
    expect(Math.abs(br.x - rightAt(70))).toBeLessThan(1)
    expect(Math.abs(bl.x - leftAt(70))).toBeLessThan(1)
    expect(Math.abs(tl.y - 10)).toBeLessThan(1)
    expect(Math.abs(br.y - 71)).toBeLessThan(1)
    // Corners are tilted, not a rectangle: the right side shifts with y.
    expect(Math.abs(tr.x - tl.x - 10)).toBeLessThan(1)
    expect(Math.abs(br.x - bl.x - 10)).toBeLessThan(1)
    expect(br.x).toBeGreaterThan(tr.x)
  })

  it('returns an axis-aligned quad for an upright rectangle', () => {
    const width = 40
    const height = 60
    const mask = new Uint8Array(width * height)
    maskTiltedRect(mask, width, height, 20, 30, 6, 8, 52, 0)
    const found = maskQuad(mask, width, height)
    expect(found).not.toBeNull()
    const quad = (found as NonNullable<typeof found>).quad
    expect(quad[0].x).toBeCloseTo(14, 0)
    expect(quad[1].x).toBeCloseTo(26, 0)
    expect(quad[0].y).toBeCloseTo(8, 0)
    expect(quad[2].y).toBeCloseTo(53, 0)
  })

  it('prefers a confident bright region over a larger dim one', () => {
    const width = 32
    const height = 24
    const mask = new Uint8Array(width * height)
    for (let y = 2; y < 9; y++) for (let x = 12; x < 24; x++) mask[y * width + x] = 135
    for (let y = 2; y < 10; y++) for (let x = 2; x < 8; x++) mask[y * width + x] = 255
    const found = maskQuad(mask, width, height)
    expect(found).not.toBeNull()
    expect((found as NonNullable<typeof found>).box).toEqual({ x: 2, y: 2, w: 6, h: 8 })
  })

  it('returns null for an empty or too-short mask', () => {
    expect(maskQuad(new Uint8Array(0), 0, 0)).toBeNull()
    expect(maskQuad(new Uint8Array(64), 8, 8)).toBeNull()
  })
})

describe('refineQuad spread', () => {
  it('keeps an accurate quad when the search is narrowed', () => {
    const width = 120
    const height = 160
    const rgba = new Uint8Array(width * height * 4)
    fillTiltedRect(rgba, width, height, 60, 80, 20, 10, 150, 0, [210, 120, 60])
    const tight: Quad = [
      { x: 40, y: 10 },
      { x: 80, y: 10 },
      { x: 80, y: 150 },
      { x: 40, y: 150 },
    ]
    const refined = refineQuad(rgba, width, height, tight, 0.35)
    for (let i = 0; i < 4; i++) {
      expect(Math.abs(refined[i].x - tight[i].x)).toBeLessThanOrEqual(1)
      expect(Math.abs(refined[i].y - tight[i].y)).toBeLessThanOrEqual(1.2)
    }
  })
})

describe('refineQuad', () => {
  it('snaps a loose axis-aligned box to the tilted edges of the spine', () => {
    const width = 160
    const height = 240
    const rgba = new Uint8Array(width * height * 4)
    fillTiltedRect(rgba, width, height, 80, 120, 20, 20, 220, 0.06, [215, 130, 50])
    // A dark vertical band inside the spine, like a title block: it must not
    // pull the side lines inside the book.
    for (let y = 45; y < 195; y++) {
      const center = 80 + 0.06 * (y - 120)
      for (let x = Math.ceil(center - 5); x < Math.floor(center + 5); x++) {
        const i = (y * width + x) * 4
        rgba[i] = 90
        rgba[i + 1] = 60
        rgba[i + 2] = 55
      }
    }
    const loose: Quad = [
      { x: 54, y: 20 },
      { x: 106, y: 20 },
      { x: 106, y: 220 },
      { x: 54, y: 220 },
    ]
    const quad = refineQuad(rgba, width, height, loose)
    const expectedLeft = (y: number) => 80 + 0.06 * (y - 120) - 20
    const expectedRight = (y: number) => 80 + 0.06 * (y - 120) + 20
    expect(quad[0].x).toBeCloseTo(expectedLeft(quad[0].y), 0)
    expect(quad[1].x).toBeCloseTo(expectedRight(quad[1].y), 0)
    expect(quad[2].x).toBeCloseTo(expectedRight(quad[2].y), 0)
    expect(quad[3].x).toBeCloseTo(expectedLeft(quad[3].y), 0)
    expect(quad[0].y).toBeCloseTo(20, 0)
    expect(quad[2].y).toBeCloseTo(221, 0)
    expect(quad[2].x - quad[3].x).toBeGreaterThan(35)
    expect(quad[2].x).toBeGreaterThan(quad[1].x + 6)
  })

  it('keeps the quad when the image has no edges to snap to', () => {
    const width = 40
    const height = 60
    const rgba = new Uint8Array(width * height * 4).fill(120)
    const quad: Quad = [
      { x: 10, y: 5 },
      { x: 28, y: 7 },
      { x: 30, y: 55 },
      { x: 12, y: 53 },
    ]
    expect(refineQuad(rgba, width, height, quad)).toEqual(quad)
  })
})
