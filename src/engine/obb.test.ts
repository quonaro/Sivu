import { describe, expect, it } from 'vitest'
import { decodeObb, obbQuad, polygonArea, polygonIntersectionArea, polygonIou } from './obb'

describe('obbQuad', () => {
  it('returns an upright rectangle clockwise from the top left', () => {
    const quad = obbQuad(50, 40, 20, 10, 0)
    expect(quad[0].x).toBeCloseTo(40, 5)
    expect(quad[0].y).toBeCloseTo(35, 5)
    expect(quad[1].x).toBeCloseTo(60, 5)
    expect(quad[1].y).toBeCloseTo(35, 5)
    expect(quad[2].x).toBeCloseTo(60, 5)
    expect(quad[2].y).toBeCloseTo(45, 5)
    expect(quad[3].x).toBeCloseTo(40, 5)
    expect(quad[3].y).toBeCloseTo(45, 5)
    expect(polygonArea(quad)).toBeCloseTo(200, 5)
  })

  it('rotates the corners around the center', () => {
    const quad = obbQuad(50, 50, 40, 20, Math.PI / 2)
    // Width 40 now runs vertically, height 20 horizontally.
    const xs = quad.map((p) => p.x)
    const ys = quad.map((p) => p.y)
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(20, 4)
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(40, 4)
    expect(polygonArea(quad)).toBeCloseTo(800, 4)
  })
})

describe('polygon IoU', () => {
  const square = (x: number, y: number, s: number) => [
    { x, y },
    { x: x + s, y },
    { x: x + s, y: y + s },
    { x, y: y + s },
  ]

  it('is 1 for identical boxes and 0 for disjoint ones', () => {
    expect(polygonIou(square(0, 0, 10), square(0, 0, 10))).toBeCloseTo(1, 6)
    expect(polygonIou(square(0, 0, 10), square(20, 20, 10))).toBe(0)
  })

  it('computes partial overlap of axis-aligned and rotated boxes', () => {
    expect(polygonIou(square(0, 0, 10), square(5, 0, 10))).toBeCloseTo(50 / 150, 5)
    const diamond = [
      { x: 5, y: 0 },
      { x: 10, y: 5 },
      { x: 5, y: 10 },
      { x: 0, y: 5 },
    ]
    const area = polygonIntersectionArea(diamond, square(0, 0, 10))
    expect(area).toBeCloseTo(50, 4)
    expect(polygonIou(diamond, square(0, 0, 10))).toBeCloseTo(0.5, 4)
  })
})

describe('decodeObb', () => {
  it('decodes channel-first output with confidence and angle', () => {
    const anchors = 4
    const channels = 6
    const out = new Float32Array(channels * anchors)
    const put = (a: number, c: number, v: number) => {
      out[c * anchors + a] = v
    }
    // Anchor 0: confident box; anchor 1: same box slightly shifted -> NMS.
    put(0, 0, 100)
    put(0, 1, 80)
    put(0, 2, 30)
    put(0, 3, 60)
    put(0, 4, 0.9)
    put(0, 5, 0.05)
    put(1, 0, 102)
    put(1, 1, 80)
    put(1, 2, 30)
    put(1, 3, 60)
    put(1, 4, 0.8)
    put(1, 5, 0.05)
    // Anchor 2: low confidence; anchor 3: different box.
    put(2, 0, 10)
    put(2, 1, 10)
    put(2, 2, 5)
    put(2, 3, 5)
    put(2, 4, 0.1)
    put(3, 0, 200)
    put(3, 1, 200)
    put(3, 2, 20)
    put(3, 3, 40)
    put(3, 4, 0.7)
    put(3, 5, 0.1)

    const found = decodeObb(out, [1, channels, anchors], { confThreshold: 0.25 })
    expect(found).toHaveLength(2)
    expect(found[0].confidence).toBeCloseTo(0.9, 5)
    expect(found[1].confidence).toBeCloseTo(0.7, 5)
    expect(found[0].quad[0].x).toBeCloseTo(obbQuad(100, 80, 30, 60, 0.05)[0].x, 4)
    expect(found[1].classIndex).toBe(0)
  })

  it('also accepts the anchors-first layout and multiple classes', () => {
    const anchors = 2
    const channels = 7 // 4 box + 2 classes + angle
    const out = new Float32Array(anchors * channels)
    const put = (a: number, c: number, v: number) => {
      out[a * channels + c] = v
    }
    put(0, 0, 50)
    put(0, 1, 50)
    put(0, 2, 10)
    put(0, 3, 10)
    put(0, 4, 0.2)
    put(0, 5, 0.8)
    put(0, 6, 0)
    const found = decodeObb(out, [1, anchors, channels])
    expect(found).toHaveLength(1)
    expect(found[0].confidence).toBeCloseTo(0.8, 5)
    expect(found[0].classIndex).toBe(1)
  })

  it('returns nothing for malformed or empty output', () => {
    expect(decodeObb(new Float32Array(0), [1, 6, 0])).toEqual([])
    expect(decodeObb(new Float32Array(10), [1, 5, 2])).toEqual([])
    expect(decodeObb(new Float32Array(12), [1, 6])).toEqual([])
  })

  it('prefers a contained overlapping box over a slightly stronger box crossing the photo edge', () => {
    const anchors = 2
    const channels = 6
    const out = new Float32Array(channels * anchors)
    const put = (a: number, c: number, v: number) => {
      out[c * anchors + a] = v
    }
    // Anchor 0: slightly stronger, but its bottom leaves the 64x64 image.
    put(0, 0, 32)
    put(0, 1, 40)
    put(0, 2, 40)
    put(0, 3, 50)
    put(0, 4, 0.67)
    put(0, 5, 0)
    // Anchor 1: contained, slightly weaker, same cover.
    put(1, 0, 32)
    put(1, 1, 32)
    put(1, 2, 40)
    put(1, 3, 44)
    put(1, 4, 0.65)
    put(1, 5, 0)
    const found = decodeObb(out, [1, channels, anchors], {
      bounds: { x: 0, y: 0, width: 64, height: 64 },
    })
    expect(found).toHaveLength(1)
    expect(found[0].confidence).toBeCloseTo(0.65, 5)
    expect(Math.max(...found[0].quad.map((p) => p.y))).toBeLessThanOrEqual(54)
  })
})
