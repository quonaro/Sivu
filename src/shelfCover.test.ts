import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  coverCrop,
  coverStrip,
  coverStripSize,
  loadCoverStrip,
  peekCoverStrip,
  SHELF_TURN_DEG,
  waitForCoverStrips,
} from './shelfCover'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('coverStripSize', () => {
  it('compresses width near the projected size with 2x oversampling', () => {
    // 100 * sin(10deg) = 17.4 CSS px * DPR 3 * 2 oversample -> 105 px, height 120 * 3.
    expect(coverStripSize({ width: 100, height: 120 }, SHELF_TURN_DEG, 3)).toEqual({
      width: 105,
      height: 360,
    })
  })

  it('clamps DPR and never produces zero-sized strips', () => {
    expect(coverStripSize({ width: 100, height: 100 }, SHELF_TURN_DEG, 0.5)).toEqual({
      width: 35,
      height: 100,
    })
    expect(coverStripSize({ width: 100, height: 100 }, SHELF_TURN_DEG, 8)).toEqual({
      width: 105,
      height: 300,
    })
    expect(coverStripSize({ width: 1, height: 1 }, SHELF_TURN_DEG, 1)).toEqual({
      width: 2,
      height: 1,
    })
  })
})

describe('coverCrop', () => {
  it('crops the sides of a wide image to fit a portrait cover box', () => {
    // Box aspect 100/120 = 0.833; image aspect 800/600 = 1.333 -> keep height.
    expect(coverCrop(800, 600, { width: 100, height: 120 })).toEqual({
      sx: 150,
      sy: 0,
      sw: 500,
      sh: 600,
    })
  })

  it('crops top and bottom of a tall image to fit a square cover box', () => {
    expect(coverCrop(400, 800, { width: 100, height: 100 })).toEqual({
      sx: 0,
      sy: 200,
      sw: 400,
      sh: 400,
    })
  })

  it('returns an empty crop for missing dimensions', () => {
    expect(coverCrop(0, 400, { width: 100, height: 100 })).toEqual({
      sx: 0,
      sy: 0,
      sw: 0,
      sh: 0,
    })
  })
})

interface FakeCanvas {
  width: number
  height: number
  draws: unknown[][]
  exported: [string, number | undefined] | null
  getContext: (id: string) => FakeContext
  toDataURL: (type: string, quality?: number) => string
}

interface FakeContext {
  imageSmoothingEnabled: boolean
  imageSmoothingQuality: string
  drawImage: (...args: unknown[]) => void
}

function fakeCanvasElement(created: FakeCanvas[]) {
  return (tag: string): Element => {
    expect(tag).toBe('canvas')
    const state: FakeCanvas = {
      width: 0,
      height: 0,
      draws: [],
      exported: null,
      getContext: () => ctx,
      toDataURL: (type, quality) => {
        state.exported = [type, quality]
        return `data:${type};base64,strip`
      },
    }
    const ctx: FakeContext = {
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
      drawImage: (...args) => {
        state.draws.push(args)
      },
    }
    created.push(state)
    return state as unknown as Element
  }
}

function stubDecodableImages(created: FakeCanvas[]) {
  vi.spyOn(document, 'createElement').mockImplementation(
    fakeCanvasElement(created) as unknown as typeof document.createElement,
  )
  class FakeImage {
    src = ''
    naturalWidth = 400
    naturalHeight = 600
    async decode(): Promise<void> {}
  }
  vi.stubGlobal('Image', FakeImage)
}

describe('coverStrip', () => {
  it('returns null when images cannot be decoded (jsdom fallback)', async () => {
    expect(
      await coverStrip('/demo/cover.webp', { width: 100, height: 120 }, SHELF_TURN_DEG, 1),
    ).toBeNull()
  })

  it('averages the cover across its width only, step by step, to the strip size', async () => {
    const created: FakeCanvas[] = []
    stubDecodableImages(created)

    const result = await coverStrip(
      '/demo/cover.webp',
      { width: 100, height: 120 },
      SHELF_TURN_DEG,
      1,
    )

    expect(result).toBe('data:image/png;base64,strip')
    // 100x120 box, crop 400x480 -> start 100x120, halve width 100->50, then fit 35x120.
    expect(created.map((canvas) => [canvas.width, canvas.height])).toEqual([
      [100, 120],
      [50, 120],
      [35, 120],
    ])
    // First draw is the centered cover crop scaled to strip height.
    expect(created[0].draws[0].slice(1)).toEqual([0, 60, 400, 480, 0, 0, 100, 120])
    // Every later draw keeps the strip height untouched (anisotropic width only).
    for (const canvas of created.slice(1)) {
      const args = canvas.draws[0] as number[]
      expect(args[4]).toBe(120)
      expect(args[8]).toBe(120)
    }
    expect(created.at(-1)?.exported).toEqual(['image/png', undefined])
  })
})

describe('cover strip cache', () => {
  it('shares one pending strip and exposes it synchronously once resolved', async () => {
    const created: FakeCanvas[] = []
    stubDecodableImages(created)
    const box = { width: 100, height: 120 }
    const source = '/cache/shared.webp'

    const first = loadCoverStrip(source, box, SHELF_TURN_DEG, 1)
    const second = loadCoverStrip(source, box, SHELF_TURN_DEG, 1)
    expect(second).toBe(first)
    expect(peekCoverStrip(source, box, SHELF_TURN_DEG, 1)).toBeNull()

    const strip = await first
    expect(strip).toBe('data:image/png;base64,strip')
    expect(created).toHaveLength(3)
    expect(peekCoverStrip(source, box, SHELF_TURN_DEG, 1)).toBe(strip)
    expect(await loadCoverStrip(source, box, SHELF_TURN_DEG, 1)).toBe(strip)
    expect(created).toHaveLength(3)
  })

  it('keys cached strips by cover size and DPR', async () => {
    const created: FakeCanvas[] = []
    stubDecodableImages(created)
    const source = '/cache/keyed.webp'
    const strip = await loadCoverStrip(source, { width: 100, height: 120 }, SHELF_TURN_DEG, 1)
    expect(strip).not.toBeNull()
    expect(peekCoverStrip(source, { width: 80, height: 120 }, SHELF_TURN_DEG, 1)).toBeNull()
    expect(peekCoverStrip(source, { width: 100, height: 120 }, SHELF_TURN_DEG, 3)).toBeNull()
    expect(peekCoverStrip(source, { width: 100, height: 120 }, SHELF_TURN_DEG, 1)).toBe(strip)
  })
})

function stubGatedImages(gate: Promise<void>): FakeCanvas[] {
  const created: FakeCanvas[] = []
  vi.spyOn(document, 'createElement').mockImplementation(
    fakeCanvasElement(created) as unknown as typeof document.createElement,
  )
  class GatedImage {
    src = ''
    naturalWidth = 400
    naturalHeight = 600
    decode(): Promise<void> {
      return gate
    }
  }
  vi.stubGlobal('Image', GatedImage)
  return created
}

describe('waitForCoverStrips', () => {
  it('resolves immediately when nothing is pending', async () => {
    await expect(waitForCoverStrips(100)).resolves.toBeUndefined()
  })

  it('waits for in-flight cover strip jobs to settle', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    stubGatedImages(gate)

    const job = loadCoverStrip('/cache/gated.webp', { width: 100, height: 120 }, SHELF_TURN_DEG, 1)
    let waited = false
    const waiting = waitForCoverStrips(200).then(() => {
      waited = true
    })
    await Promise.resolve()
    expect(waited).toBe(false)

    release()
    await job
    await waiting
    expect(waited).toBe(true)
  })

  it('returns after the timeout when strip decoding stalls', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    stubGatedImages(gate)

    const job = loadCoverStrip(
      '/cache/stalled.webp',
      { width: 100, height: 120 },
      SHELF_TURN_DEG,
      1,
    )
    await expect(waitForCoverStrips(15)).resolves.toBeUndefined()

    release()
    await job
  })
})
