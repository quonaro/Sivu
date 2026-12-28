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
  79, 58, 25, 255, 101, 69, 30, 255, 123, 80, 36, 255, 144, 90, 40, 255, 164, 99, 44, 255, 185, 109,
  49, 255, 205, 118, 52, 255, 227, 129, 57, 255, 85, 71, 42, 255, 107, 82, 47, 255, 128, 93, 52,
  255, 150, 104, 57, 255, 170, 112, 61, 255, 190, 121, 64, 255, 210, 131, 68, 255, 232, 142, 74,
  255, 89, 83, 57, 255, 111, 94, 62, 255, 135, 107, 70, 255, 10, 10, 10, 255, 175, 126, 77, 255,
  194, 133, 79, 255, 215, 143, 84, 255, 237, 154, 89, 255, 94, 95, 73, 255, 116, 106, 78, 255, 137,
  117, 83, 255, 159, 128, 88, 255, 178, 136, 91, 255, 198, 145, 94, 255, 218, 154, 98, 255, 240,
  165, 103, 255, 99, 107, 88, 255, 120, 118, 93, 255, 141, 128, 98, 255, 162, 138, 102, 255, 181,
  147, 105, 255, 255, 255, 255, 128, 222, 165, 113, 255, 245, 177, 119, 255, 105, 120, 105, 255,
  125, 130, 109, 255, 146, 141, 114, 255, 166, 150, 117, 255, 187, 160, 122, 255, 207, 169, 125,
  255, 228, 180, 130, 255, 251, 191, 136, 255,
]

function lumaOf(r: number, g: number, b: number): number {
  return Math.trunc((r * 77 + g * 150 + b * 29) / 256)
}

function pixel(out: ArrayLike<number>, w: number, x: number, y: number): number[] {
  const i = (y * w + x) * 4
  return [out[i], out[i + 1], out[i + 2], out[i + 3]]
}

describe('enhanceImage', () => {
  it('matches the shared Go fixture exactly', () => {
    expect(Array.from(enhanceImage(fixture(), 8, 6))).toEqual(EXPECTED)
  })

  it('handles invalid dimensions and short buffers', () => {
    expect(enhanceImage(new Uint8Array(3), 2, 2).length).toBe(0)
    expect(enhanceImage(new Uint8Array(0), 0, 0).length).toBe(0)
  })

  it('keeps a multi-colour cover recognisable instead of destroying its colours', () => {
    const w = 60
    const h = 90
    const rgba = new Uint8ClampedArray(w * h * 4)
    const before: number[] = []
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4
        let r = 30 + x * 0.2
        let g = 25 + x * 0.1
        let b = 20 + x * 0.1
        if (y >= 30 && y < 60) {
          // Saturated red title band.
          r = 200
          g = 35
          b = 45
        } else if (y >= 60) {
          // Light paper with dark lettering.
          r = 220
          g = 210
          b = 190
          if (x >= 20 && x <= 23 && y >= 70 && y <= 84) {
            r = 40
            g = 35
            b = 30
          }
        }
        rgba[i] = r
        rgba[i + 1] = g
        rgba[i + 2] = b
        rgba[i + 3] = y === 5 && x === 5 ? 128 : 255
        before.push(...pixel(rgba, w, x, y))
      }
    }
    const out = enhanceImage(rgba, w, h)
    for (let i = 0; i < before.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        // No pixel may jump by a wild amount: the old glare-baseline pass
        // turned covers into neon noise.
        expect(Math.abs(out[i + c] - before[i + c])).toBeLessThan(90)
      }
    }
    // Dark top stays dark, coloured band stays saturated red, paper stays light.
    const dark = pixel(out, w, 10, 10)
    expect(lumaOf(dark[0], dark[1], dark[2])).toBeLessThan(60)
    const red = pixel(out, w, 10, 45)
    expect(red[0]).toBeGreaterThan(red[1] * 2)
    expect(red[0]).toBeGreaterThan(red[2] * 2)
    const paper = pixel(out, w, 50, 70)
    expect(lumaOf(paper[0], paper[1], paper[2])).toBeGreaterThan(170)
    // Alpha is preserved untouched.
    expect(pixel(out, w, 5, 5)[3]).toBe(128)
  })

  it('expands the tonal range of a low-contrast faded surface without blowing up saturation', () => {
    const w = 32
    const h = 32
    const rgba = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4
        const t = (x + y) / (w + h - 2)
        rgba[i] = 170 + t * 18
        rgba[i + 1] = 120 + t * 12
        rgba[i + 2] = 62 + t * 8
        rgba[i + 3] = 255
      }
    }
    const out = enhanceImage(rgba, w, h)
    const lumasIn: number[] = []
    const lumasOut: number[] = []
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4
        lumasIn.push(lumaOf(rgba[i], rgba[i + 1], rgba[i + 2]))
        lumasOut.push(lumaOf(out[i], out[i + 1], out[i + 2]))
      }
    }
    const spread = (a: number[]) => Math.max(...a) - Math.min(...a)
    expect(spread(lumasOut)).toBeGreaterThan(spread(lumasIn) * 1.1)
    const mid = pixel(out, w, 16, 16)
    expect(mid[2]).toBeLessThan(mid[0])
    expect(mid[2]).toBeGreaterThan(20)
  })

  it('adds a mild unsharp halo at strong edges while keeping flat areas intact', () => {
    const w = 40
    const h = 20
    const rgba = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4
        const dark = x >= 16 && x <= 23
        rgba[i] = dark ? 30 : 220
        rgba[i + 1] = dark ? 30 : 220
        rgba[i + 2] = dark ? 30 : 220
        rgba[i + 3] = 255
      }
    }
    const out = enhanceImage(rgba, w, h)
    const lightNear = pixel(out, w, 15, 10)[0]
    const lightFar = pixel(out, w, 5, 10)[0]
    const darkNear = pixel(out, w, 16, 10)[0]
    const darkFar = pixel(out, w, 20, 10)[0]
    expect(lightNear).toBeGreaterThan(lightFar)
    expect(darkNear).toBeLessThan(darkFar)
    // Flat centres are not crushed: same luma order and no clipping to black.
    expect(darkFar).toBeGreaterThan(0)
  })
})
