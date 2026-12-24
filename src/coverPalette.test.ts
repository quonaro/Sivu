import { describe, expect, it } from 'vitest'
import { coverPalette, paletteFromPixels } from './coverPalette'

function pixels(colors: Array<[number, number, number]>, count: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(colors.length * count * 4)
  let offset = 0
  for (const [r, g, b] of colors) {
    for (let i = 0; i < count; i++) {
      data[offset++] = r
      data[offset++] = g
      data[offset++] = b
      data[offset++] = 255
    }
  }
  return data
}

describe('paletteFromPixels', () => {
  it('builds a dark spine palette from a dominant colored cover', () => {
    const palette = paletteFromPixels(pixels([[40, 160, 90]], 100))
    expect(palette).not.toBeNull()
    expect(palette?.from).toMatch(/^hsl\(145 60% 43%\)$/)
    expect(palette?.to).toMatch(/^hsl\(145 60% 35%\)$/)
    expect(palette?.ink).toMatch(/^hsl\(/)
  })

  it('keeps a light cover light and takes the accent from its colored pixels', () => {
    const data = pixels(
      [
        [245, 245, 245],
        [40, 160, 90],
      ],
      20,
    )
    // Repeat the light background so it is clearly dominant, like a white
    // cover with a green title.
    const palette = paletteFromPixels(pixels([[245, 245, 245]], 200))
    expect(palette?.from).toBe('hsl(0 0% 94%)')
    expect(palette?.to).toBe('hsl(0 0% 90%)')
    expect(palette?.ink).toBe('hsl(0 10% 16%)')

    const mixed = new Uint8ClampedArray(data.length + 40 * 4)
    mixed.set(data)
    for (let i = 0; i < 40; i++) {
      const offset = data.length + i * 4
      mixed[offset] = 245
      mixed[offset + 1] = 245
      mixed[offset + 2] = 245
      mixed[offset + 3] = 255
    }
    expect(paletteFromPixels(mixed)?.accent).toMatch(/^hsl\(145 /)
  })

  it('returns null for empty or fully transparent pixels', () => {
    expect(paletteFromPixels(new Uint8ClampedArray())).toBeNull()
    expect(paletteFromPixels(new Uint8ClampedArray([10, 20, 30, 0]))).toBeNull()
  })
})

describe('coverPalette', () => {
  it('resolves to null when images cannot be decoded (jsdom)', async () => {
    expect(await coverPalette('/demo/cover.webp')).toBeNull()
    expect(await coverPalette(undefined)).toBeNull()
  })
})
