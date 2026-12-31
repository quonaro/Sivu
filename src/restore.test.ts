import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const helpers = vi.hoisted(() => ({
  decodeImage: vi.fn(async () => ({ naturalWidth: 384, naturalHeight: 576 })),
}))

vi.mock('./imageFile', () => ({
  decodeImage: helpers.decodeImage,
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

const W = 64
const H = 96

class MockWorker {
  static instances: MockWorker[] = []
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: (() => void) | null = null
  terminate = vi.fn()
  fail = false

  constructor() {
    MockWorker.instances.push(this)
  }

  postMessage(message: { id: number; type: string }, transfer?: Transferable[]) {
    void transfer
    if (message.type === 'warm') {
      this.onmessage?.({ data: { id: message.id, type: 'ready' } } as MessageEvent)
      return
    }
    if (this.fail) {
      this.onmessage?.({
        data: { id: message.id, type: 'error', message: 'model offline' },
      } as MessageEvent)
      return
    }
    const output = new Float32Array(3 * W * H)
    output.fill(0.5)
    this.onmessage?.({
      data: { id: message.id, type: 'result', output },
    } as MessageEvent)
  }
}

beforeEach(() => {
  MockWorker.instances = []
  vi.resetModules()
  vi.stubGlobal('Worker', MockWorker)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
    putImageData: vi.fn(),
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'high',
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4),
      width: w,
      height: h,
    }),
  } as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
    'data:image/jpeg;base64,restored',
  )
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

describe('cover restoration', () => {
  it('packs RGBA into an NCHW RGB tensor in [0,1]', async () => {
    const { packRestoreInput, RESTORE_HEIGHT, RESTORE_WIDTH } = await import('./restore')
    const rgba = new Uint8ClampedArray(RESTORE_WIDTH * RESTORE_HEIGHT * 4)
    rgba[0] = 255
    rgba[1] = 128
    rgba[2] = 51
    rgba[3] = 255
    const packed = packRestoreInput(rgba)
    const plane = RESTORE_WIDTH * RESTORE_HEIGHT
    expect(packed.length).toBe(plane * 3)
    expect(packed[0]).toBeCloseTo(1, 5)
    expect(packed[plane]).toBeCloseTo(128 / 255, 5)
    expect(packed[2 * plane]).toBeCloseTo(0.2, 5)
  })

  it('builds a residual and applies it smoothly to full-resolution pixels', async () => {
    const { applyResidual, restoreResidual, RESTORE_HEIGHT, RESTORE_WIDTH } = await import(
      './restore'
    )
    const plane = RESTORE_WIDTH * RESTORE_HEIGHT
    const input = new Float32Array(plane * 3)
    input.fill(0.4)
    const output = new Float32Array(plane * 3)
    output.fill(0.4)
    output[0] = 0.6
    output[1] = Number.NaN
    const residual = restoreResidual(output, input)
    expect(residual[0]).toBeCloseTo(0.2, 5)
    expect(residual[1]).toBe(0)

    // Uniform grey full-res image; residual only on the first channel thins out
    // away from the first low-res pixel.
    const width = 256
    const height = 384
    const rgba = new Uint8ClampedArray(width * height * 4)
    rgba.fill(100)
    for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255
    const out = applyResidual(rgba, width, height, residual)
    expect(out[0]).toBeGreaterThan(100)
    expect(out[1]).toBe(100)
    expect(out[3]).toBe(255)
    // At the far corner the positive residual has faded out.
    const far = (width * height - 1) * 4
    expect(out[far]).toBeGreaterThanOrEqual(100)
    expect(out[far] - 100).toBeLessThan(out[0] - 100)
  })

  it('returns the restored data URL from the worker', async () => {
    const { restoreCover } = await import('./restore')
    const restored = await restoreCover('data:image/jpeg;base64,shot')
    expect(restored).toBe('data:image/jpeg;base64,restored')
    expect(MockWorker.instances).toHaveLength(1)
    expect(helpers.decodeImage).toHaveBeenCalledWith('data:image/jpeg;base64,shot')
  })

  it('returns null when the model fails so the caller keeps the photo', async () => {
    const { restoreCover } = await import('./restore')
    const original = MockWorker.prototype.postMessage
    MockWorker.prototype.postMessage = function (this: MockWorker, message, transfer) {
      this.fail = true
      original.call(this, message, transfer)
    }
    try {
      const restored = await restoreCover('data:image/jpeg;base64,shot')
      expect(restored).toBeNull()
    } finally {
      MockWorker.prototype.postMessage = original
    }
  })

  it('returns null when no worker is available', async () => {
    vi.stubGlobal('Worker', undefined)
    const { restoreCover } = await import('./restore')
    expect(await restoreCover('data:image/jpeg;base64,shot')).toBeNull()
  })

  it('letterboxes a spine strip into the 64x96 model input by edge replication', async () => {
    const { packSpineInput, spineStripWidth, RESTORE_HEIGHT, RESTORE_WIDTH } = await import(
      './restore'
    )
    expect(spineStripWidth(120, 960)).toBe(12)
    expect(spineStripWidth(640, 480)).toBe(RESTORE_WIDTH)
    expect(spineStripWidth(1, 1000)).toBe(1)

    const lw = 16
    const rgba = new Uint8ClampedArray(lw * RESTORE_HEIGHT * 4)
    for (let x = 0; x < lw; x++) {
      for (let y = 0; y < RESTORE_HEIGHT; y++) {
        const j = (y * lw + x) * 4
        rgba[j] = x * 10
        rgba[j + 1] = x * 10
        rgba[j + 2] = x * 10
        rgba[j + 3] = 255
      }
    }
    const packed = packSpineInput(rgba, lw)
    const plane = RESTORE_WIDTH * RESTORE_HEIGHT
    const offset = (RESTORE_WIDTH - lw) / 2
    // Left padding replicates the first column; the right padding the last.
    expect(packed[offset - 1] * 255).toBeCloseTo(0, 4)
    expect(packed[offset + 3] * 255).toBeCloseTo(30, 4)
    expect(packed[offset + lw] * 255).toBeCloseTo(150, 4)
    expect(packed[plane + offset + 3] * 255).toBeCloseTo(30, 4)
    expect(packed[2 * plane + offset + 3] * 255).toBeCloseTo(30, 4)
  })

  it('clamps the spine residual and samples only the strip region', async () => {
    const { applySpineResidual, RESTORE_HEIGHT, RESTORE_WIDTH, SPINE_RESIDUAL_LIMIT } =
      await import('./restore')
    const width = 32
    const height = 128
    const rgba = new Uint8ClampedArray(width * height * 4)
    rgba.fill(100)
    for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255
    const residual = new Float32Array(3 * RESTORE_WIDTH * RESTORE_HEIGHT)
    residual.fill(1)
    const out = applySpineResidual(rgba, width, height, residual, 8)
    const delta = Math.round(SPINE_RESIDUAL_LIMIT * 255)
    expect(out[0]).toBe(100 + delta)
    expect(out[3]).toBe(255)
    const alphaOut = applySpineResidual(rgba, width, height, residual.fill(Number.NaN), 8)
    expect(alphaOut[0]).toBe(100)
  })

  it('restores a spine through the worker', async () => {
    const { restoreSpine } = await import('./restore')
    const restored = await restoreSpine('data:image/jpeg;base64,spine')
    expect(restored).toBe('data:image/jpeg;base64,restored')
    expect(MockWorker.instances).toHaveLength(1)
    expect(helpers.decodeImage).toHaveBeenCalledWith('data:image/jpeg;base64,spine')
  })

  it('returns null when spine restoration fails', async () => {
    const { restoreSpine } = await import('./restore')
    const original = MockWorker.prototype.postMessage
    MockWorker.prototype.postMessage = function (this: MockWorker, message, transfer) {
      this.fail = true
      original.call(this, message, transfer)
    }
    try {
      expect(await restoreSpine('data:image/jpeg;base64,spine')).toBeNull()
    } finally {
      MockWorker.prototype.postMessage = original
    }
  })

  it('preloads the model with a warm-up message', async () => {
    const { preloadRestore } = await import('./restore')
    await expect(preloadRestore()).resolves.toBeUndefined()
    expect(MockWorker.instances).toHaveLength(1)
  })
})
