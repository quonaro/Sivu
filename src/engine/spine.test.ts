import { describe, expect, it } from 'vitest'
import { expandArea, locateSpine, type Region, refineEdges } from './spine'

const region = (x: number, y: number, w: number, h: number, score: number): Region => ({
  x,
  y,
  w,
  h,
  score,
})

describe('locateSpine', () => {
  it('returns null without regions', () => {
    expect(locateSpine([], 100, 120)).toBeNull()
  })

  it('prefers a tall region near the middle and merges the ones stacked under it', () => {
    const regions = [
      region(10, 10, 40, 20, 250), // wide and strong: not a spine
      region(45, 20, 12, 60, 200), // spine, upper part
      region(46, 82, 12, 40, 180), // spine, lower part
    ]
    expect(locateSpine(regions, 100, 120)).toEqual({ x: 45, y: 20, w: 13, h: 102, score: 200 })
  })

  it('returns null when nothing is spine-shaped', () => {
    const regions = [region(5, 5, 40, 10, 100), region(50, 40, 30, 12, 220)]
    expect(locateSpine(regions, 100, 120)).toBeNull()
  })

  it('does not chain from the spine into a hand beside it', () => {
    const regions = [
      region(45, 20, 10, 60, 200), // the spine
      region(38, 30, 14, 40, 150), // a text blob overlapping the spine
      region(32, 10, 12, 96, 180), // the hand: taller, overlapping the widened union
    ]
    expect(locateSpine(regions, 100, 120)).toEqual({ x: 38, y: 20, w: 17, h: 60, score: 200 })
  })
})

describe('expandArea', () => {
  it('grows by a share of the area and clamps to the frame', () => {
    expect(expandArea({ x: 0.5, y: 0.5, w: 0.25, h: 0.25 }, 1)).toEqual({
      x: 0.25,
      y: 0.25,
      w: 0.75,
      h: 0.75,
    })
    expect(expandArea({ x: 0, y: 0.5, w: 0.25, h: 0.25 }, 1)).toEqual({
      x: 0,
      y: 0.25,
      w: 0.5,
      h: 0.75,
    })
  })
})

describe('refineEdges', () => {
  it('grows a text seed to the spine edges, not to the outer edge of the hand', () => {
    const width = 64
    const height = 80
    const rgba = new Uint8Array(width * height * 4)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4
        const [r, g, b] =
          x >= 20 && x < 40 ? [220, 140, 50] : x >= 8 && x < 20 ? [175, 160, 155] : [90, 85, 80]
        rgba[i] = r
        rgba[i + 1] = g
        rgba[i + 2] = b
        rgba[i + 3] = 255
      }
    }
    const seed = region(24, 10, 12, 60, 200)
    expect(refineEdges(rgba, width, height, seed)).toEqual({
      x: 20,
      y: 10,
      w: 20,
      h: 60,
      score: 200,
    })
  })

  it('accepts edges that step the same way when the spine surface between them matches', () => {
    // A bright hand on the left and a dark wall on the right: both outer steps
    // go the same way, so only the matching spine surface can vouch for the pair.
    const width = 96
    const height = 120
    const rgba = new Uint8Array(width * height * 4)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4
        const [r, g, b] =
          x >= 40 && x < 58 ? [210, 140, 60] : x < 40 ? [205, 195, 190] : [60, 50, 40]
        rgba[i] = r
        rgba[i + 1] = g
        rgba[i + 2] = b
        rgba[i + 3] = 255
      }
    }
    const seed = region(44, 20, 10, 80, 200)
    expect(refineEdges(rgba, width, height, seed)).toEqual({
      x: 40,
      y: 20,
      w: 18,
      h: 80,
      score: 200,
    })
  })
})
