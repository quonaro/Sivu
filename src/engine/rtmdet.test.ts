import { describe, expect, it } from 'vitest'
import { decodeRtmdet } from './rtmdet'

const SIZE = 64 // 8x8 + 4x4 + 2x2 = 84 anchors
const ANCHORS = 84

function emptyOutput(): Float32Array {
  return new Float32Array(ANCHORS * 6)
}

function setAnchor(
  out: Float32Array,
  anchor: number,
  values: [number, number, number, number, number, number],
) {
  for (let c = 0; c < 6; c++) out[anchor * 6 + c] = values[c]
}

describe('decodeRtmdet', () => {
  it('decodes a box from distances, offset and angle', () => {
    const out = emptyOutput()
    // Level 0 (stride 8), y=2, x=3 => anchor 2*8+3=19, point (24,16).
    // d_left/d_top/d_right/d_bottom = 10/5/10/5 => w=20, h=10.
    setAnchor(out, 19, [2.0, 10, 5, 10, 5, 0])
    const detections = decodeRtmdet(out, [1, ANCHORS, 6], { inputSize: SIZE })
    expect(detections).toHaveLength(1)
    const det = detections[0]
    expect(det.confidence).toBeCloseTo(1 / (1 + Math.exp(-2)), 5)
    expect(det.quad[0].x).toBeCloseTo(14, 5)
    expect(det.quad[0].y).toBeCloseTo(11, 5)
    expect(det.quad[1].x).toBeCloseTo(34, 5)
    expect(det.quad[1].y).toBeCloseTo(11, 5)
    expect(det.quad[2].x).toBeCloseTo(34, 5)
    expect(det.quad[2].y).toBeCloseTo(21, 5)
    expect(det.quad[3].x).toBeCloseTo(14, 5)
    expect(det.quad[3].y).toBeCloseTo(21, 5)
  })

  it('accepts channels-first layout', () => {
    const out = new Float32Array(6 * ANCHORS)
    // anchor 0 at (0, 0), channels-first [1, 6, anchors].
    const values = [3, 8, 6, 8, 6, 0]
    for (let c = 0; c < 6; c++) out[c * ANCHORS] = values[c]
    const detections = decodeRtmdet(out, [1, 6, ANCHORS], { inputSize: SIZE })
    expect(detections).toHaveLength(1)
    const xs = detections[0].quad.map((p) => p.x)
    const ys = detections[0].quad.map((p) => p.y)
    expect(Math.min(...xs)).toBeCloseTo(-8, 5)
    expect(Math.max(...xs)).toBeCloseTo(8, 5)
    expect(Math.min(...ys)).toBeCloseTo(-6, 5)
    expect(Math.max(...ys)).toBeCloseTo(6, 5)
  })

  it('regularises le90 angles and keeps the rotated quad', () => {
    const out = emptyOutput()
    // Same box rotated by 45 degrees at anchor 19.
    const angle = Math.PI / 4
    setAnchor(out, 19, [2.0, 10, 5, 10, 5, angle])
    const detections = decodeRtmdet(out, [1, ANCHORS, 6], { inputSize: SIZE })
    expect(detections).toHaveLength(1)
    const xs = detections[0].quad.map((p) => p.x)
    const span = Math.max(...xs) - Math.min(...xs)
    // Projection width of a 20x10 box rotated 45deg is 30/sqrt(2).
    expect(span).toBeCloseTo(30 / Math.SQRT2, 4)
  })

  it('suppresses overlapping detections and respects the confidence threshold', () => {
    const out = emptyOutput()
    setAnchor(out, 19, [2.0, 20, 10, 20, 10, 0])
    setAnchor(out, 20, [1.0, 20, 10, 20, 10, 0])
    // Below threshold.
    setAnchor(out, 0, [-5, 10, 5, 10, 5, 0])
    const detections = decodeRtmdet(out, [1, ANCHORS, 6], { inputSize: SIZE })
    expect(detections).toHaveLength(1)
    expect(detections[0].confidence).toBeCloseTo(1 / (1 + Math.exp(-2)), 5)
  })

  it('returns nothing for malformed tensors or anchor counts', () => {
    const out = new Float32Array(12)
    expect(decodeRtmdet(out, [1, ANCHORS, 6], { inputSize: SIZE })).toEqual([])
    expect(decodeRtmdet(out, [1, 6, ANCHORS], { inputSize: SIZE })).toEqual([])
    expect(decodeRtmdet(out, [1, 2, 6], { inputSize: SIZE })).toEqual([])
    expect(decodeRtmdet(out, [1, ANCHORS, 4], { inputSize: SIZE })).toEqual([])
  })
})
