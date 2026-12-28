// Cover restoration with the tiny NAFNet model on ONNX Runtime Web (WebGPU
// with WASM fallback), isolated in a dedicated worker.
//
// The model works on a 64x96 downscale of the classic-normalised crop and
// predicts the restored low-resolution cover; the difference is treated as a
// smooth correction (glare, faded print, lighting, colour cast) and added to
// the full-resolution pixels, so text and fine detail stay sharp. Everything
// stays on-device; any failure (no worker, model offline, timeout) returns
// null and the caller keeps the classic-normalised photo.

import { decodeImage, fitWithin } from './imageFile'

/** Fixed model input size: a 2:3 cover downscaled to 64x96. */
export const RESTORE_WIDTH = 64
export const RESTORE_HEIGHT = 96
const TIMEOUT_MS = 20000
const MODEL_URL = '/models/sivu-cover-restore.onnx'
/** Longest side of the restored cover stored in the book row. */
const MAX_SIDE = 1280

interface Pending {
  resolve: (output: Float32Array) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

interface RestoreRequest {
  id: number
  type: 'run' | 'warm'
  input?: Float32Array
}

interface RestoreResponse {
  id: number
  type: 'result' | 'error' | 'ready'
  output?: Float32Array
  message?: string
}

let worker: Worker | null = null
let nextId = 1
let warming: Promise<void> | null = null
const pending = new Map<number, Pending>()

function failAll(error: Error) {
  for (const [, entry] of pending) {
    clearTimeout(entry.timer)
    entry.reject(error)
  }
  pending.clear()
}

function ensureWorker(): Worker | null {
  if (worker) return worker
  if (typeof Worker === 'undefined') return null
  try {
    const created = new Worker(new URL('./restoreWorker.ts', import.meta.url), {
      type: 'module',
    })
    created.onmessage = (event: MessageEvent<RestoreResponse>) => {
      const message = event.data
      const entry = pending.get(message.id)
      if (!entry) return
      pending.delete(message.id)
      clearTimeout(entry.timer)
      if (message.type === 'result' && message.output) entry.resolve(message.output)
      else if (message.type === 'error')
        entry.reject(new Error(message.message ?? 'restore failed'))
      else entry.resolve(new Float32Array(0))
    }
    created.onerror = () => {
      failAll(new Error('restore worker failed'))
      created.terminate()
      if (worker === created) worker = null
    }
    worker = created
    return created
  } catch {
    return null
  }
}

function request(input?: Float32Array): Promise<Float32Array> {
  const active = ensureWorker()
  if (!active) return Promise.reject(new Error('restore worker unavailable'))
  const id = nextId++
  return new Promise<Float32Array>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error('restore timeout'))
    }, TIMEOUT_MS)
    pending.set(id, { resolve, reject, timer })
    const message: RestoreRequest = input ? { id, type: 'run', input } : { id, type: 'warm' }
    // The input stays usable here (the residual subtracts it after the run);
    // the tiny 64x96 tensor is cheap to clone.
    active.postMessage(message)
  })
}

/** Starts loading the model in the background; safe to call repeatedly. */
export function preloadRestore(): Promise<void> {
  if (!warming) {
    warming = request()
      .then(() => undefined)
      .catch(() => {
        warming = null
      })
  }
  return warming
}

/** Packs RGBA pixels into the model's NCHW RGB [0,1] float tensor. */
export function packRestoreInput(rgba: ArrayLike<number>): Float32Array {
  const plane = RESTORE_WIDTH * RESTORE_HEIGHT
  const out = new Float32Array(3 * plane)
  for (let i = 0; i < plane; i++) {
    const j = i * 4
    out[i] = rgba[j] / 255
    out[plane + i] = rgba[j + 1] / 255
    out[2 * plane + i] = rgba[j + 2] / 255
  }
  return out
}

/** Smooth correction = model prediction minus its low-resolution input. */
export function restoreResidual(output: Float32Array, input: Float32Array): Float32Array {
  const size = 3 * RESTORE_WIDTH * RESTORE_HEIGHT
  const residual = new Float32Array(size)
  for (let i = 0; i < size && i < output.length; i++) {
    const value = output[i] - input[i]
    residual[i] = Number.isFinite(value) ? value : 0
  }
  return residual
}

interface Axis {
  i0: Int32Array
  i1: Int32Array
  frac: Float32Array
}

function upsampleAxis(src: number, dst: number): Axis {
  const i0 = new Int32Array(dst)
  const i1 = new Int32Array(dst)
  const frac = new Float32Array(dst)
  for (let i = 0; i < dst; i++) {
    const pos = ((i + 0.5) * src) / dst - 0.5
    const clamped = pos < 0 ? 0 : pos > src - 1 ? src - 1 : pos
    const lo = Math.floor(clamped)
    i0[i] = lo
    i1[i] = Math.min(src - 1, lo + 1)
    frac[i] = clamped - lo
  }
  return { i0, i1, frac }
}

/**
 * Adds a 64x96 smooth residual (RGB in [-1,1]) to full-resolution RGBA pixels
 * with bilinear sampling, returning a new opaque RGBA buffer.
 */
export function applyResidual(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  residual: Float32Array,
): Uint8ClampedArray {
  const lw = RESTORE_WIDTH
  const lh = RESTORE_HEIGHT
  const plane = lw * lh
  const ax = upsampleAxis(lw, width)
  const ay = upsampleAxis(lh, height)
  const out = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    const y0 = ay.i0[y] * lw
    const y1 = ay.i1[y] * lw
    const fy = ay.frac[y]
    for (let x = 0; x < width; x++) {
      const x0 = ax.i0[x]
      const x1 = ax.i1[x]
      const fx = ax.frac[x]
      const w00 = (1 - fx) * (1 - fy)
      const w10 = fx * (1 - fy)
      const w01 = (1 - fx) * fy
      const w11 = fx * fy
      const j = (y * width + x) * 4
      for (let c = 0; c < 3; c++) {
        const p = c * plane
        const delta =
          residual[p + y0 + x0] * w00 +
          residual[p + y0 + x1] * w10 +
          residual[p + y1 + x0] * w01 +
          residual[p + y1 + x1] * w11
        const value = Math.round(rgba[j + c] + delta * 255)
        out[j + c] = value < 0 ? 0 : value > 255 ? 255 : value
      }
      out[j + 3] = 255
    }
  }
  return out
}

/**
 * Restores a cropped cover photo (data URL) with the ONNX model. Returns null
 * instead of throwing when the model or worker is unavailable; callers then
 * keep the classic-normalised photo.
 */
export async function restoreCover(dataUrl: string): Promise<string | null> {
  if (!dataUrl) return null
  try {
    const img = await decodeImage(dataUrl)
    if (!img || !img.naturalWidth || !img.naturalHeight) return null
    const size = fitWithin(img.naturalWidth, img.naturalHeight, MAX_SIDE)
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) return null
    context.drawImage(img, 0, 0, size.width, size.height)
    const pixels = context.getImageData(0, 0, size.width, size.height).data

    const low = document.createElement('canvas')
    low.width = RESTORE_WIDTH
    low.height = RESTORE_HEIGHT
    const lowContext = low.getContext('2d', { willReadFrequently: true })
    if (!lowContext) return null
    lowContext.imageSmoothingEnabled = true
    lowContext.imageSmoothingQuality = 'high'
    lowContext.drawImage(img, 0, 0, RESTORE_WIDTH, RESTORE_HEIGHT)
    const input = packRestoreInput(
      lowContext.getImageData(0, 0, RESTORE_WIDTH, RESTORE_HEIGHT).data,
    )

    const output = await request(input)
    if (!output || output.length < 3 * RESTORE_WIDTH * RESTORE_HEIGHT) return null
    const restored = applyResidual(pixels, size.width, size.height, restoreResidual(output, input))
    context.putImageData(new ImageData(restored, size.width, size.height), 0, 0)
    return canvas.toDataURL('image/jpeg', 0.92)
  } catch {
    return null
  }
}

/** Model URL, exported for tests that mock the worker protocol. */
export const RESTORE_MODEL_URL = MODEL_URL
