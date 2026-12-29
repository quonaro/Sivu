import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ort = vi.hoisted(() => {
  const state = {
    createActive: 0,
    maxCreateActive: 0,
    runActive: 0,
    maxRunActive: 0,
    createCalls: 0,
    runCalls: 0,
    failCreate: 0,
  }

  class FakeTensor {
    type: string
    data: Float32Array
    dims: number[]
    constructor(type: string, data: Float32Array, dims: number[]) {
      this.type = type
      this.data = data
      this.dims = dims
    }
  }

  const InferenceSession = {
    async create(url: string) {
      state.createCalls++
      state.createActive++
      state.maxCreateActive = Math.max(state.maxCreateActive, state.createActive)
      await new Promise((resolve) => setTimeout(resolve, 5))
      state.createActive--
      if (state.failCreate > 0) {
        state.failCreate--
        throw new Error('model offline')
      }
      return {
        url,
        inputNames: ['input'],
        outputNames: ['output'],
        async run() {
          state.runCalls++
          state.runActive++
          state.maxRunActive = Math.max(state.maxRunActive, state.runActive)
          await new Promise((resolve) => setTimeout(resolve, 5))
          state.runActive--
          const size = url.includes('u2net') ? 320 * 320 : 32 * 32
          return {
            output: new FakeTensor('float32', new Float32Array(size), [1, 1, 32, 32]),
          }
        },
      }
    },
  }

  const wasmEnv = { wasmPaths: '', numThreads: 1, proxy: false }

  return { state, wasmEnv, FakeTensor, InferenceSession }
})

vi.mock('onnxruntime-web/webgpu', () => ({
  env: { wasm: ort.wasmEnv },
  Tensor: ort.FakeTensor,
  InferenceSession: ort.InferenceSession,
}))

const source = {} as CanvasImageSource

beforeEach(() => {
  ort.state.createActive = 0
  ort.state.maxCreateActive = 0
  ort.state.runActive = 0
  ort.state.maxRunActive = 0
  ort.state.createCalls = 0
  ort.state.runCalls = 0
  ort.state.failCreate = 0
  ort.wasmEnv.proxy = false
  vi.resetModules()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
    fillRect: vi.fn(),
    putImageData: vi.fn(),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4),
      width: w,
      height: h,
    }),
  } as unknown as CanvasRenderingContext2D)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('OCR model cold start', () => {
  it('serializes preload warm-up and detection runs', async () => {
    const ocr = await import('./ocr')

    await Promise.all([ocr.preloadDetector('balanced'), ocr.detectBook(source, 640, 480)])

    expect(ort.state.createCalls).toBe(1)
    expect(ort.state.runCalls).toBe(2)
    expect(ort.state.maxRunActive).toBe(1)
  })

  it('creates different model sessions one at a time', async () => {
    const ocr = await import('./ocr')

    await Promise.all([ocr.detectBook(source, 640, 480), ocr.detectSpine(source, 640, 480)])

    expect(ort.state.createCalls).toBe(2)
    expect(ort.state.maxCreateActive).toBe(1)
    expect(ort.state.maxRunActive).toBe(1)
  })

  it('retries a saliency session that failed to load', async () => {
    ort.state.failCreate = 1
    const ocr = await import('./ocr')

    await expect(ocr.detectBook(source, 640, 480)).rejects.toThrow('model offline')
    await expect(ocr.detectBook(source, 640, 480)).resolves.toBeNull()
    expect(ort.state.createCalls).toBe(2)
  })

  it('runs WASM inference through the proxy worker on Android', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Chrome/159 Mobile',
    )
    const ocr = await import('./ocr')

    await ocr.preloadDetector('sivu')

    expect(ort.wasmEnv.proxy).toBe(true)
  })

  it('keeps direct WASM/WebGPU sessions on desktop', async () => {
    const ocr = await import('./ocr')

    await ocr.preloadDetector('sivu')

    expect(ort.wasmEnv.proxy).toBe(false)
  })
})
