// Cover restoration with the tiny NAFNet model on ONNX Runtime Web (WebGPU
// with WASM fallback), isolated in a dedicated worker. The network restores
// scanned front/back covers: faded print, specular blobs ("the faded circle"),
// uneven light, colour cast, blur and noise. Everything stays on-device; any
// failure (no worker, model offline, timeout) returns null and the caller keeps
// the classic normalised photo.

import { decodeImage } from './imageFile'

/** Fixed model input size (portrait ~2:3 cover, multiple of 16). */
export const RESTORE_WIDTH = 384
export const RESTORE_HEIGHT = 576
const TIMEOUT_MS = 20000
const MODEL_URL = '/models/sivu-cover-restore.onnx'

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
    if (input) active.postMessage(message, [input.buffer])
    else active.postMessage(message)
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

/** Converts the model output back to opaque RGBA pixels. */
export function unpackRestoreOutput(data: Float32Array): Uint8ClampedArray {
  const plane = RESTORE_WIDTH * RESTORE_HEIGHT
  const out = new Uint8ClampedArray(plane * 4)
  for (let i = 0; i < plane; i++) {
    const j = i * 4
    for (let c = 0; c < 3; c++) {
      const value = Number.isFinite(data[c * plane + i]) ? Math.round(data[c * plane + i] * 255) : 0
      out[j + c] = value < 0 ? 0 : value > 255 ? 255 : value
    }
    out[j + 3] = 255
  }
  return out
}

interface CanvasSource {
  canvas: HTMLCanvasElement
  context: CanvasRenderingContext2D
  pixels: Uint8ClampedArray
}

function drawSource(img: HTMLImageElement): CanvasSource | null {
  const canvas = document.createElement('canvas')
  canvas.width = RESTORE_WIDTH
  canvas.height = RESTORE_HEIGHT
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  context.drawImage(img, 0, 0, RESTORE_WIDTH, RESTORE_HEIGHT)
  const image = context.getImageData(0, 0, RESTORE_WIDTH, RESTORE_HEIGHT)
  return { canvas, context, pixels: image.data }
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
    const source = drawSource(img)
    if (!source) return null
    const input = packRestoreInput(source.pixels)
    const output = await request(input)
    if (!output || output.length < 3 * RESTORE_WIDTH * RESTORE_HEIGHT) return null
    const restored = unpackRestoreOutput(output)
    source.context.putImageData(new ImageData(restored, RESTORE_WIDTH, RESTORE_HEIGHT), 0, 0)
    return source.canvas.toDataURL('image/jpeg', 0.92)
  } catch {
    return null
  }
}

/** Model URL, exported for tests that mock the worker protocol. */
export const RESTORE_MODEL_URL = MODEL_URL
