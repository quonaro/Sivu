import { describe, expect, it } from 'vitest'
import { blend, fitsAim, iou, RectTracker, toStageRect } from './detection'

const rect = (x: number, y: number, w: number, h: number) => ({ x, y, w, h })
const box = rect(0.2, 0.2, 0.4, 0.4)

describe('iou', () => {
  it('is 1 for equal rects and 0 for apart ones', () => {
    expect(iou(box, box)).toBe(1)
    expect(iou(box, rect(0.8, 0.8, 0.1, 0.1))).toBe(0)
  })

  it('measures partial overlap', () => {
    // Half of the box overlaps: 0.4*0.2 area inside each.
    expect(iou(box, rect(0.4, 0.2, 0.4, 0.4))).toBeCloseTo(0.08 / 0.24)
  })
})

describe('blend', () => {
  it('interpolates between rects', () => {
    const mid = blend(box, rect(0.4, 0.4, 0.2, 0.2), 0.5)
    expect(mid.x).toBeCloseTo(0.3)
    expect(mid.y).toBeCloseTo(0.3)
    expect(mid.w).toBeCloseTo(0.3)
    expect(mid.h).toBeCloseTo(0.3)
    expect(blend(box, rect(0, 0, 0, 0), 0)).toEqual(box)
  })
})

describe('toStageRect', () => {
  it('maps a video rect onto a cover-fitted stage', () => {
    // 4:3 video in a 2:3 stage: the video fills the height, sides are cropped.
    const stage = { width: 300, height: 450 }
    const video = { width: 400, height: 300 }
    const got = toStageRect(rect(0, 0, 400, 300), video, stage)
    // Scale 1.5 -> shown 600x450, offset x = -150.
    expect(got).toEqual(rect(0, 0, 1, 1))
    const half = toStageRect(rect(100, 75, 200, 150), video, stage)
    expect(half?.x).toBeCloseTo(0)
    expect(half?.w).toBeCloseTo(1)
    expect(half?.y).toBeCloseTo(0.25)
    expect(half?.h).toBeCloseTo(0.5)
  })

  it('returns null without sizes', () => {
    expect(toStageRect(box, { width: 0, height: 0 }, { width: 10, height: 10 })).toBeNull()
    expect(toStageRect(box, { width: 10, height: 10 }, { width: 0, height: 0 })).toBeNull()
  })
})

describe('RectTracker', () => {
  it('adopts a rect after two matching detections', () => {
    const tracker = new RectTracker()
    expect(tracker.push(box)).toBeNull()
    expect(tracker.push(box)).toEqual(box)
  })

  it('follows a moving rect smoothly', () => {
    const tracker = new RectTracker()
    tracker.push(box)
    tracker.push(box)
    const moved = tracker.push(rect(0.24, 0.2, 0.4, 0.4))
    expect(moved?.x).toBeCloseTo(0.2 + 0.04 * 0.35)
  })

  it('ignores a single stray rect', () => {
    const tracker = new RectTracker()
    tracker.push(box)
    tracker.push(box)
    const stray = rect(0.8, 0.8, 0.1, 0.1)
    expect(tracker.push(stray)).toEqual(box)
    expect(tracker.push(null)).toEqual(box)
  })

  it('jumps to a new rect once it sticks', () => {
    const tracker = new RectTracker()
    tracker.push(box)
    tracker.push(box)
    const other = rect(0.7, 0.7, 0.2, 0.2)
    tracker.push(other)
    expect(tracker.push(other)).toEqual(other)
  })

  it('keeps the last outline through a few misses, then clears', () => {
    const tracker = new RectTracker()
    tracker.push(box)
    tracker.push(box)
    for (let i = 0; i < 7; i++) expect(tracker.push(null)).toEqual(box)
    expect(tracker.push(null)).toBeNull()
    expect(tracker.current).toBeNull()
  })

  it('resets', () => {
    const tracker = new RectTracker()
    tracker.push(box)
    tracker.push(box)
    tracker.reset()
    expect(tracker.current).toBeNull()
    expect(tracker.push(box)).toBeNull()
  })
})

describe('fitsAim', () => {
  // Tall and narrow, like a spine.
  const spine = rect(0.4, 0.1, 0.15, 0.8)

  it('accepts a box inside the aim and its margin', () => {
    expect(fitsAim(spine, spine, 0.15)).toBe(true)
    expect(fitsAim(rect(0.39, 0.12, 0.17, 0.76), spine, 0.15)).toBe(true)
  })

  it('rejects a box that drifts off the aim', () => {
    // A face-sized box around the photo: far wider than the aimed spine.
    expect(fitsAim(rect(0.1, 0.15, 0.75, 0.7), spine, 0.15)).toBe(false)
    // Another subject sitting in the margin, not touching the aim.
    expect(fitsAim(rect(0.55, 0.05, 0.2, 0.2), spine, 0.15)).toBe(false)
  })

  it('rejects degenerate rects', () => {
    expect(fitsAim(rect(0.4, 0.1, 0, 0.8), spine, 0.15)).toBe(false)
    expect(fitsAim(spine, rect(0.4, 0.1, 0, 0.8), 0.15)).toBe(false)
  })
})
