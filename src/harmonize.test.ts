import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const tints: Record<string, [number, number, number]> = {
  dim: [80, 80, 80],
  mid: [100, 100, 100],
  bright: [120, 120, 120],
  white: [220, 220, 220],
}

vi.mock('./imageFile', () => ({
  decodeImage: vi.fn(async (url: string) => {
    const tint = tints[url]
    if (!tint) return null
    return { naturalWidth: 40, naturalHeight: 60, tint }
  }),
  fitWithin: (width: number, height: number, maxSide: number) => {
    const longest = Math.max(width, height)
    if (!longest || longest <= maxSide) return { width, height }
    const scale = maxSide / longest
    return {
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
    }
  },
}))

const encoded: string[] = []

beforeEach(() => {
  encoded.length = 0
  vi.resetModules()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    const canvas = this
    const ctx = {
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'high',
      image: null as { tint?: [number, number, number] } | null,
      drawImage(image: { tint?: [number, number, number] }) {
        this.image = image
      },
      getImageData(_x: number, _y: number, w: number, h: number) {
        const data = new Uint8ClampedArray(w * h * 4)
        const tint = this.image?.tint ?? [0, 0, 0]
        for (let i = 0; i < w * h; i++) {
          data[i * 4] = tint[0]
          data[i * 4 + 1] = tint[1]
          data[i * 4 + 2] = tint[2]
          data[i * 4 + 3] = 255
        }
        return { data, width: w, height: h }
      },
      putImageData(image: { data: Uint8ClampedArray }) {
        ;(canvas as unknown as { output?: Uint8ClampedArray }).output = image.data
      },
    }
    ;(canvas as unknown as { output?: Uint8ClampedArray }).output = undefined
    return ctx as unknown as CanvasRenderingContext2D
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    const out = (this as unknown as { output?: Uint8ClampedArray }).output
    const label = out ? `encoded:${Math.round(out[0])}` : 'encoded:none'
    encoded.push(label)
    return label
  })
  vi.stubGlobal(
    'ImageData',
    class {
      data: Uint8ClampedArray
      width: number
      height: number
      constructor(data: Uint8ClampedArray, width: number, height: number) {
        this.data = data
        this.width = width
        this.height = height
      }
    },
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function solid(width: number, height: number, r: number, g: number, b: number) {
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = r
    rgba[i * 4 + 1] = g
    rgba[i * 4 + 2] = b
    rgba[i * 4 + 3] = 255
  }
  return rgba
}

describe('side statistics and gains', () => {
  it('measures median luma and the cast of bright neutral pixels', async () => {
    const { measureSide } = await import('./harmonize')
    const dark = measureSide(solid(8, 8, 80, 80, 80), 8, 8)
    expect(dark.luma).toBe(80)
    expect(dark.cast).toBeNull()

    const bright = measureSide(solid(8, 8, 200, 200, 200), 8, 8)
    expect(bright.luma).toBe(200)
    expect(bright.cast?.[0]).toBeCloseTo(1, 5)
    expect(bright.cast?.[2]).toBeCloseTo(1, 5)

    const warm = measureSide(solid(8, 8, 225, 200, 180), 8, 8)
    expect(warm.cast?.[0]).toBeGreaterThan(1)
    expect(warm.cast?.[2]).toBeLessThan(1)
  })

  it('moves faces toward their common luma and white balance', async () => {
    const { harmonizationGains, measureSide } = await import('./harmonize')
    const dark = measureSide(solid(8, 8, 200, 185, 160), 8, 8)
    const light = measureSide(solid(8, 8, 225, 200, 180), 8, 8)
    const [darkGain, lightGain] = harmonizationGains([dark, light])
    expect(darkGain.luma).toBeGreaterThan(1)
    expect(lightGain.luma).toBeLessThan(1)
    expect(darkGain.color[0]).toBeGreaterThan(1)
    expect(lightGain.color[0]).toBeLessThan(1)
    expect(darkGain.identity).toBe(false)
    expect(lightGain.identity).toBe(false)
  })

  it('leaves a single face or already matching faces untouched', async () => {
    const { harmonizationGains, measureSide } = await import('./harmonize')
    const a = measureSide(solid(8, 8, 100, 100, 100), 8, 8)
    expect(harmonizationGains([a])[0].identity).toBe(true)
    const b = measureSide(solid(8, 8, 100, 100, 100), 8, 8)
    expect(harmonizationGains([a, b]).every((gain) => gain.identity)).toBe(true)
  })

  it('applies a clamped linear gain and keeps alpha', async () => {
    const { applyGain } = await import('./harmonize')
    const rgba = solid(2, 1, 200, 100, 50)
    const out = applyGain(rgba, 2, 1, { luma: 1.25, color: [1, 1, 1], identity: false })
    expect(out[0]).toBe(250)
    expect(out[1]).toBe(125)
    expect(out[2]).toBe(63)
    expect(out[3]).toBe(255)
    const clamped = applyGain(rgba, 2, 1, { luma: 10, color: [1, 1, 1], identity: false })
    expect(clamped[0]).toBe(255)
  })
})

describe('data URL harmonization', () => {
  it('re-encodes only faces whose gain differs from one', async () => {
    const { harmonizeSides } = await import('./harmonize')
    const result = await harmonizeSides({ cover: 'mid', spine: 'dim', coverBack: 'bright' })
    expect(result.cover).toBe('mid')
    expect(result.spine).toBe('encoded:100')
    expect(result.coverBack).toBe('encoded:100')
    expect(encoded).toEqual(['encoded:100', 'encoded:100'])
  })

  it('keeps both strings when sides already match or cannot be decoded', async () => {
    const { harmonizeSides } = await import('./harmonize')
    const same = await harmonizeSides({ cover: 'mid', spine: 'mid' })
    expect(same).toEqual({ cover: 'mid', spine: 'mid' })
    expect(encoded).toEqual([])

    const broken = await harmonizeSides({ cover: 'unknown', spine: 'dim' })
    expect(broken).toEqual({ cover: 'unknown', spine: 'dim' })
    expect(encoded).toEqual([])

    const single = await harmonizeSides({ spine: 'dim' })
    expect(single).toEqual({ spine: 'dim' })
  })

  it('matches a replacement side to the stored references only', async () => {
    const { matchSideTo } = await import('./harmonize')
    expect(await matchSideTo('dim', [])).toBe('dim')
    expect(await matchSideTo('bright', ['mid'])).toBe('encoded:100')
    expect(await matchSideTo('bright', ['bright'])).toBe('bright')
  })
})
