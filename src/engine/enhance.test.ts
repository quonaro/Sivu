import { describe, expect, it } from 'vitest'
import { enhanceImage } from './enhance'

// Parity contract shared with engine/enhance_test.go - change both sides together.
function fixture(): Uint8ClampedArray {
  const w = 8
  const h = 6
  const rgba = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      rgba[i] = 80 + x * 20 + y * 5
      rgba[i + 1] = 60 + x * 10 + y * 12
      rgba[i + 2] = 30 + x * 5 + y * 15
      rgba[i + 3] = 255
    }
  }
  // A dark blot, a white glare spot and a semi-transparent pixel.
  let i = (2 * w + 3) * 4
  rgba[i] = 20
  rgba[i + 1] = 20
  rgba[i + 2] = 20
  i = (4 * w + 5) * 4
  rgba[i] = 255
  rgba[i + 1] = 255
  rgba[i + 2] = 255
  rgba[i + 3] = 128
  return rgba
}

const EXPECTED = [
  148, 112, 60, 255, 172, 125, 66, 255, 189, 131, 66, 255, 197, 126, 58, 255, 205, 123, 52, 255,
  211, 119, 44, 255, 227, 124, 44, 255, 253, 135, 49, 255, 157, 127, 77, 255, 182, 140, 83, 255,
  198, 146, 82, 255, 206, 142, 74, 255, 213, 138, 68, 255, 222, 134, 60, 255, 237, 138, 60, 255,
  255, 150, 66, 255, 158, 136, 88, 255, 183, 150, 95, 255, 198, 154, 94, 255, 36, 27, 18, 255, 216,
  146, 78, 255, 222, 142, 71, 255, 238, 146, 71, 255, 255, 159, 76, 255, 155, 141, 96, 255, 180,
  155, 103, 255, 195, 157, 100, 255, 201, 154, 92, 255, 209, 150, 85, 255, 218, 145, 77, 255, 234,
  148, 74, 255, 255, 162, 81, 255, 149, 144, 103, 255, 174, 158, 110, 255, 190, 163, 108, 255, 197,
  157, 98, 255, 205, 153, 90, 255, 255, 255, 249, 128, 228, 151, 80, 255, 255, 165, 87, 255, 145,
  149, 111, 255, 168, 162, 118, 255, 183, 166, 116, 255, 191, 160, 104, 255, 199, 155, 95, 255, 208,
  151, 87, 255, 224, 153, 84, 255, 251, 167, 91, 255,
]

describe('enhanceImage', () => {
  it('matches the shared Go fixture exactly', () => {
    expect(Array.from(enhanceImage(fixture(), 8, 6))).toEqual(EXPECTED)
  })

  it('handles invalid dimensions and short buffers', () => {
    expect(enhanceImage(new Uint8Array(3), 2, 2).length).toBe(0)
    expect(enhanceImage(new Uint8Array(0), 0, 0).length).toBe(0)
  })

  it('removes a flash hotspot from a coloured surface and keeps text and alpha', () => {
    const w = 40
    const h = 120
    const rgba = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let r = 232
        let g = 156
        let b = 58
        // A white printed stroke over the orange spine.
        if (x >= 14 && x <= 17 && y >= 30 && y <= 90) {
          r = 255
          g = 250
          b = 242
        }
        // Additive white flash glare around the middle.
        const d = ((x - 14) / 11) ** 2 + ((y - 55) / 34) ** 2
        const glow = Math.exp(-d) * 130
        const i = (y * w + x) * 4
        rgba[i] = Math.min(255, r + glow)
        rgba[i + 1] = Math.min(255, g + glow)
        rgba[i + 2] = Math.min(255, b + glow)
        rgba[i + 3] = x === 3 && y === 7 ? 128 : 255
      }
    }
    const out = enhanceImage(rgba, w, h)
    const px = (x: number, y: number) => {
      const i = (y * w + x) * 4
      return [out[i], out[i + 1], out[i + 2], out[i + 3]] as const
    }
    const plain = px(2, 5)
    const lit = px(28, 55)
    // The hotspot is flattened to the same orange as the unlit part instead
    // of turning white/cyan.
    for (let c = 0; c < 3; c++) expect(Math.abs(lit[c] - plain[c])).toBeLessThan(25)
    expect(lit[2]).toBeLessThan(80)
    // White text stays clearly brighter than the surface under the flash.
    const text = px(15, 55)
    const lumaOf = (p: readonly number[]) => Math.round(0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2])
    expect(lumaOf(text) - lumaOf(lit)).toBeGreaterThan(60)
    expect(px(3, 7)[3]).toBe(128)
  })
})
