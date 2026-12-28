// Dedicated worker for the cover-restoration model. Running ONNX Runtime in
// its own worker keeps the inference off the UI thread and gives the model
// its own WASM stack, so it never interleaves with the OCR sessions on the
// main thread. The model predicts a restored downscaled cover (64x96); the
// main thread turns the difference into a smooth residual for the full-res
// crop.

import * as ort from 'onnxruntime-web/webgpu'
import { allowWebGpu } from './webgpu'

const MODEL_URL = '/models/sivu-cover-restore.onnx'
export const RESTORE_WIDTH = 64
export const RESTORE_HEIGHT = 96

interface RunRequest {
  id: number
  type: 'run'
  input: Float32Array
}

interface WarmRequest {
  id: number
  type: 'warm'
}

interface WorkerScope {
  onmessage: ((event: MessageEvent<RunRequest | WarmRequest>) => void) | null
  postMessage(message: unknown, transfer?: Transferable[]): void
}

let session: Promise<ort.InferenceSession> | null = null
let queue: Promise<void> = Promise.resolve()

function configureOrt() {
  if (import.meta.env.DEV) ort.env.wasm.wasmPaths = '/node_modules/onnxruntime-web/dist/'
  const cores = navigator.hardwareConcurrency || 1
  ort.env.wasm.numThreads =
    typeof SharedArrayBuffer === 'undefined' ? 1 : Math.max(1, Math.min(4, cores))
}

function canUseWebGpu(): boolean {
  return allowWebGpu(navigator.userAgent) && 'gpu' in navigator
}

async function createSession(): Promise<ort.InferenceSession> {
  configureOrt()
  if (canUseWebGpu()) {
    try {
      return await ort.InferenceSession.create(MODEL_URL, {
        executionProviders: ['webgpu', 'wasm'],
        graphOptimizationLevel: 'all',
      })
    } catch {
      // No usable GPU adapter in the worker: fall back to WASM below.
    }
  }
  return ort.InferenceSession.create(MODEL_URL, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  })
}

function restoreSession(): Promise<ort.InferenceSession> {
  if (!session) {
    session = createSession()
    session.catch(() => {
      session = null
    })
  }
  return session
}

async function run(input: Float32Array): Promise<Float32Array> {
  const ready = await restoreSession()
  const tensor = new ort.Tensor('float32', input, [1, 3, RESTORE_HEIGHT, RESTORE_WIDTH])
  const outputs = await ready.run({ [ready.inputNames[0]]: tensor })
  return outputs[ready.outputNames[0]].data as Float32Array
}

const scope = self as unknown as WorkerScope

scope.onmessage = (event) => {
  const request = event.data
  const task = async () => {
    try {
      if (request.type === 'warm') {
        await restoreSession()
        scope.postMessage({ id: request.id, type: 'ready' })
        return
      }
      const output = await run(request.input)
      scope.postMessage({ id: request.id, type: 'result', output }, [output.buffer])
    } catch (error) {
      scope.postMessage({ id: request.id, type: 'error', message: String(error) })
    }
  }
  queue = queue.then(task, task)
}
