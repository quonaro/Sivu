import { describe, expect, it } from 'vitest'
import { largestRegion } from './mask'

// Parity contract shared with engine/mask_test.go - change both sides together.
describe('largestRegion', () => {
  it('returns the biggest connected blob', () => {
    const w = 16
    const h = 12
    const mask = new Uint8Array(w * h)
    const fill = (x0: number, y0: number, x1: number, y1: number, v: number) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) mask[y * w + x] = v
    }
    fill(2, 2, 6, 6, 200) // 16 pixels
    fill(10, 1, 14, 9, 255) // 32 pixels: the winner
    fill(0, 10, 4, 12, 90) // below the threshold
    expect(largestRegion(mask, w, h)).toEqual({ x: 10, y: 1, w: 4, h: 8, area: 32 })
  })

  it('handles empty masks and short buffers', () => {
    expect(largestRegion(new Uint8Array(0), 0, 0)).toBeNull()
    expect(largestRegion(new Uint8Array(10), 8, 8)).toBeNull()
    expect(largestRegion(new Uint8Array(8 * 8), 8, 8)).toBeNull()
  })
})
