// On-device text detection: a tiny PP-OCRv6 detector on ONNX Runtime Web
// (WebGPU for static-shape models with WASM fallback) plus the pure
// postprocess that turns its probability map into boxes.
//
// The model is fetched lazily on first use and cached by the browser; nothing
// ever leaves the device.

import * as ort from 'onnxruntime-web/webgpu'
import { decodeRtmdet } from './engine/rtmdet'
import { maskQuad, refineQuad } from './engine/quad'
import { locateSpine, type Region, refineEdges } from './engine/spine'
import { textBoxes } from './engine/textbox'
import {
  ctcDecode,
  parseSpineRead,
  pickBetterRead,
  QUALITY_CASCADE_CONFIDENCE,
  selectTextBoxes,
  type CtcResult,
  type RecognizedLine,
  type SpineRead,
} from './ocrText'
import type { DetectModel } from './types'
import { allowWebGpu } from './webgpu'
import type { Quad } from './warp'

export type { SpineRead } from './ocrText'

export { locateSpine } from './engine/spine'
export type { Region } from './engine/spine'

/** A region of the source to scan, in shares of the frame. */
export interface Area {
  x: number
  y: number
  w: number
  h: number
}

/** Longest side fed to the detector: bigger finds smaller text, costs time. */
const MAX_SIDE = 960
/** The detector works on 32-pixel strides. */
const STRIDE = 32
const MODEL_URL = '/models/ppocrv6_tiny_det.onnx'
/** Side the saliency model expects; it squashes the image into it. */
const SALIENCY_SIZE = 320
const SALIENCY_URL = '/models/u2netp.onnx'
/** Own Apache-2.0 RTMDet-R-tiny model: 640 px letterboxed input, one "book" class. */
const SIVU_SIZE = 640
const SIVU_PAD = 114
const SIVU_URL = '/models/sivu-rtmdet.onnx'
/** ImageNet normalization the text detector was trained with (RGB order). */
const MEAN = [0.485, 0.456, 0.406]
const STD = [0.229, 0.224, 0.225]
/** RTMDet image preprocessor: BGR order, 0..255 pixels. */
const RTMDET_MEAN_BGR = [103.53, 116.28, 123.675]
const RTMDET_STD_BGR = [57.375, 57.12, 58.395]

interface DetectProfile {
  /** Longest side of the text detector input. */
  maxSide: number
  /** Longest side of the image used for edge snapping. */
  edgeSide: number
}

const PROFILES: Record<DetectModel, DetectProfile> = {
  speed: { maxSide: 480, edgeSide: 480 },
  balanced: { maxSide: MAX_SIDE, edgeSide: 720 },
  quality: { maxSide: 1280, edgeSide: 960 },
  // Sivu has its own model; the text/saliency fallbacks run like balanced.
  sivu: { maxSide: MAX_SIDE, edgeSide: 720 },
}

/** Cyrillic + Latin PP-OCRv6 recognizers (Apache-2.0, same dictionary). */
const REC_MODEL_URLS = {
  tiny: '/models/ppocrv6_tiny_rec_cyrillic.onnx',
  small: '/models/ppocrv6_small_rec_cyrillic.onnx',
} as const
type RecognizerKind = keyof typeof REC_MODEL_URLS
const REC_DICT_URL = '/models/ppocrv6_tiny_rec_cyrillic_dict.json'
/** Recognizer input height; width grows with the line up to REC_MAX_WIDTH. */
const REC_HEIGHT = 48
const REC_MAX_WIDTH = 1280
let session: Promise<ort.InferenceSession> | null = null
let saliencySession: Promise<ort.InferenceSession> | null = null
let sivuSession: Promise<ort.InferenceSession> | null = null
let recChars: Promise<string[]> | null = null
let sivuWarm: Promise<void> | null = null
let saliencyWarm: Promise<void> | null = null
let gpuSupport: Promise<boolean> | null = null
const recSessions: Partial<Record<RecognizerKind, Promise<ort.InferenceSession>>> = {}

// onnxruntime-web keeps one WASM module/stack per page: parallel
// `InferenceSession.create` calls hit initWasm's "multiple calls" guard, and
// overlapping `run` calls interleave the shared stack. Both show up on cold
// start (e.g. opening a gallery photo while preloadDetector is still warming),
// so creation and inference are serialized.
let sessionCreate: Promise<void> = Promise.resolve()
let inferenceRun: Promise<void> = Promise.resolve()

function runExclusive<T>(task: () => Promise<T>): Promise<T> {
  const result = inferenceRun.then(task)
  inferenceRun = result.then(
    () => undefined,
    () => undefined,
  )
  return result
}

interface GpuNavigator extends Navigator {
  gpu?: { requestAdapter(): Promise<unknown> }
}

/** True when a WebGPU adapter is present and allowed; cached for the app lifetime. */
function webGpuAvailable(): Promise<boolean> {
  if (!gpuSupport) {
    const gpu = (navigator as GpuNavigator).gpu
    gpuSupport =
      gpu && allowWebGpu(navigator.userAgent)
        ? gpu
            .requestAdapter()
            .then((adapter) => !!adapter)
            .catch(() => false)
        : Promise.resolve(false)
  }
  return gpuSupport
}

/** Configures the runtime once for every session. */
function configureOrt() {
  // Vite serves the wasm binary as an asset in production, but in dev the
  // package path is what it can serve as a module next to the .wasm.
  if (import.meta.env.DEV) ort.env.wasm.wasmPaths = '/node_modules/onnxruntime-web/dist/'
  // One thread where SharedArrayBuffer is unavailable (iOS WebView); up to
  // four threads otherwise so Android can use the CPU cores it has.
  const cores = navigator.hardwareConcurrency || 1
  ort.env.wasm.numThreads =
    typeof SharedArrayBuffer === 'undefined' ? 1 : Math.max(1, Math.min(4, cores))
  // Mobile WebViews have no usable WebGPU (ADR 0031), so every model runs on
  // WASM on the JS thread: creating the 22 MB Sivu session and its warm-up run
  // froze the scanner while it opened. ORT's proxy worker moves session create
  // and inference off the UI thread on those platforms; desktop keeps the
  // direct path because WebGPU is fast there.
  ort.env.wasm.proxy = !allowWebGpu(navigator.userAgent)
}

/**
 * Creates a session. Static-shape models (our OBB detector and U2NetP) run on
 * WebGPU when the browser exposes an adapter, with WASM as the per-node and
 * whole-session fallback. Models with dynamic width/height (PP-OCR det/rec)
 * stay on WASM: WebGPU recompiles a shader per new shape, which stalls on every
 * line length.
 */
function createSession(url: string, useWebGpu = false): Promise<ort.InferenceSession> {
  const result = sessionCreate.then(() => createSessionNow(url, useWebGpu))
  sessionCreate = result.then(
    () => undefined,
    () => undefined,
  )
  return result
}

async function createSessionNow(url: string, useWebGpu: boolean): Promise<ort.InferenceSession> {
  configureOrt()
  if (useWebGpu && (await webGpuAvailable())) {
    try {
      return await ort.InferenceSession.create(url, {
        executionProviders: ['webgpu', 'wasm'],
        graphOptimizationLevel: 'all',
      })
    } catch {
      // No usable GPU adapter/permission: continue on WASM below.
    }
  }
  return ort.InferenceSession.create(url, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  })
}

/** Loads the text detector once: wasm and model are cached after that. */
function detector(): Promise<ort.InferenceSession> {
  if (!session) {
    session = createSession(MODEL_URL)
    session.catch(() => {
      session = null
    })
  }
  return session
}

/** Loads the saliency model once: wasm/gpu and model are cached after that. */
function saliency(): Promise<ort.InferenceSession> {
  if (!saliencySession) {
    saliencySession = createSession(SALIENCY_URL, true)
    saliencySession.catch(() => {
      saliencySession = null
    })
  }
  return saliencySession
}

/** Loads the own OBB model once; a failed load (e.g. older build) can be retried. */
function sivu(): Promise<ort.InferenceSession> {
  if (!sivuSession) {
    sivuSession = createSession(SIVU_URL, true)
    sivuSession.catch(() => {
      sivuSession = null
    })
  }
  return sivuSession
}

/** Loads a recognizer once; a failed load can be retried. */
function recognizer(kind: RecognizerKind): Promise<ort.InferenceSession> {
  const existing = recSessions[kind]
  if (existing) return existing
  const created = createSession(REC_MODEL_URLS[kind])
  created.catch(() => {
    delete recSessions[kind]
  })
  recSessions[kind] = created
  return created
}

/**
 * Starts loading and warming the detection model while the camera preview is
 * still running, so the first shutter press does not pay the WebGPU shader or
 * WASM JIT compile time. Safe to call repeatedly; failures are ignored and
 * retried on the next model use.
 */
export function preloadDetector(model: DetectModel): Promise<void> {
  if (model === 'sivu') {
    if (!sivuWarm) {
      sivuWarm = sivu()
        .then((ready) =>
          runExclusive(() =>
            ready.run({
              [ready.inputNames[0]]: new ort.Tensor(
                'float32',
                new Float32Array(3 * SIVU_SIZE * SIVU_SIZE),
                [1, 3, SIVU_SIZE, SIVU_SIZE],
              ),
            }),
          ),
        )
        .then(() => undefined)
        .catch(() => {
          sivuWarm = null
        })
    }
    return sivuWarm
  }
  if (!saliencyWarm) {
    saliencyWarm = saliency()
      .then((ready) =>
        runExclusive(() =>
          ready.run({
            [ready.inputNames[0]]: new ort.Tensor(
              'float32',
              new Float32Array(3 * SALIENCY_SIZE * SALIENCY_SIZE),
              [1, 3, SALIENCY_SIZE, SALIENCY_SIZE],
            ),
          }),
        ),
      )
      .then(() => undefined)
      .catch(() => {
        saliencyWarm = null
      })
  }
  return saliencyWarm
}

/** Loads the recognizer character dictionary once. */
function dictionary(): Promise<string[]> {
  if (!recChars) {
    recChars = fetch(REC_DICT_URL).then((res) => {
      if (!res.ok) throw new Error(`OCR dictionary HTTP ${res.status}`)
      return res.json() as Promise<string[]>
    })
    recChars.catch(() => {
      recChars = null
    })
  }
  return recChars
}

/** One analyzed frame: the resized RGBA pixels, the probability map, the
 * source offset of the scanned area and the scale back to source pixels. */
interface Frame {
  data: Uint8ClampedArray
  prob: Uint8Array
  pw: number
  ph: number
  ox: number
  oy: number
  scale: number
}

/** The part of the source to scan, in source pixels. */
function scanArea(width: number, height: number, area?: Area) {
  const ox = Math.floor(Math.max(0, Math.min(1, area?.x ?? 0)) * width)
  const oy = Math.floor(Math.max(0, Math.min(1, area?.y ?? 0)) * height)
  const sw = Math.max(1, Math.min(width - ox, Math.round((area?.w ?? 1) * width)))
  const sh = Math.max(1, Math.min(height - oy, Math.round((area?.h ?? 1) * height)))
  return { ox, oy, sw, sh }
}

/** The scan area resized proportionally for colour-edge snapping. */
interface AreaFrame {
  data: Uint8ClampedArray
  w: number
  h: number
  ox: number
  oy: number
  sw: number
  sh: number
}

function loadAreaFrame(
  source: CanvasImageSource,
  width: number,
  height: number,
  area: Area | undefined,
  maxSide: number,
): AreaFrame | null {
  if (width < 1 || height < 1) return null
  const { ox, oy, sw, sh } = scanArea(width, height, area)
  const scale = Math.min(1, maxSide / Math.max(sw, sh))
  const w = Math.max(1, Math.round(sw * scale))
  const h = Math.max(1, Math.round(sh * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(source, ox, oy, sw, sh, 0, 0, w, h)
  const data = ctx.getImageData(0, 0, w, h).data
  return { data, w, h, ox, oy, sw, sh }
}

/** Builds a source-space region from its four crop corners. */
function regionFromQuad(quad: Quad, score: number): Region {
  let x0 = Number.POSITIVE_INFINITY
  let y0 = Number.POSITIVE_INFINITY
  let x1 = Number.NEGATIVE_INFINITY
  let y1 = Number.NEGATIVE_INFINITY
  for (const p of quad) {
    if (p.x < x0) x0 = p.x
    if (p.y < y0) y0 = p.y
    if (p.x > x1) x1 = p.x
    if (p.y > y1) y1 = p.y
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, score, quad }
}

/**
 * Resizes, pads, normalizes and runs the detector on an image. When area is
 * given, only that part of the source is scanned - the book is where the user
 * aims, and the crop gets more pixels per glyph.
 */
async function analyze(
  source: CanvasImageSource,
  width: number,
  height: number,
  area?: Area,
  maxSide = MAX_SIDE,
): Promise<Frame | null> {
  if (width < 1 || height < 1) return null
  const { ox, oy, sw, sh } = scanArea(width, height, area)
  // Upscale small crops (a narrow spine fills little of the frame) so tiny
  // glyphs reach the detector at a usable size; large photos still shrink.
  const scale = Math.min(maxSide / Math.max(sw, sh), 4)
  const w = Math.max(1, Math.round(sw * scale))
  const h = Math.max(1, Math.round(sh * scale))
  const pw = Math.ceil(w / STRIDE) * STRIDE
  const ph = Math.ceil(h / STRIDE) * STRIDE
  const canvas = document.createElement('canvas')
  canvas.width = pw
  canvas.height = ph
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, pw, ph)
  ctx.drawImage(source, ox, oy, sw, sh, 0, 0, w, h)
  const data = ctx.getImageData(0, 0, pw, ph).data
  const plane = pw * ph
  const input = new Float32Array(3 * plane)
  for (let i = 0; i < plane; i++) {
    for (let c = 0; c < 3; c++) input[c * plane + i] = (data[i * 4 + c] / 255 - MEAN[c]) / STD[c]
  }
  const tensor = new ort.Tensor('float32', input, [1, 3, ph, pw])
  const ortSession = await detector()
  const outputs = await runExclusive(() => ortSession.run({ [ortSession.inputNames[0]]: tensor }))
  const map = outputs[ortSession.outputNames[0]].data as Float32Array
  const prob = new Uint8Array(plane)
  for (let i = 0; i < plane; i++) {
    const v = Math.round(map[i] * 255)
    prob[i] = Math.min(255, Math.max(0, v))
  }
  return { data, prob, pw, ph, ox, oy, scale }
}

function toSource(region: Region, frame: Frame): Region {
  return {
    x: frame.ox + region.x / frame.scale,
    y: frame.oy + region.y / frame.scale,
    w: region.w / frame.scale,
    h: region.h / frame.scale,
    score: region.score,
  }
}

/**
 * Runs text detection on an image and returns its text regions in source
 * pixels, best first. Empty when there is no text; a load failure rejects and
 * callers treat it as best-effort.
 */
export async function detectTextRegions(
  source: CanvasImageSource,
  width: number,
  height: number,
  area?: Area,
): Promise<Region[]> {
  const frame = await analyze(source, width, height, area)
  if (!frame) return []
  return textBoxes(frame.prob, frame.pw, frame.ph).map((b) => toSource(b, frame))
}

/**
 * Finds the book in an image: the spine-like text cluster, grown to the
 * object's physical edges and snapped to a tilted quadrilateral. Null when
 * nothing convincing is found.
 */
export async function detectSpine(
  source: CanvasImageSource,
  width: number,
  height: number,
  area?: Area,
  model: DetectModel = 'balanced',
): Promise<Region | null> {
  const profile = PROFILES[model]
  const frame = await analyze(source, width, height, area, profile.maxSide)
  if (!frame) return null
  const spine = locateSpine(textBoxes(frame.prob, frame.pw, frame.ph), frame.pw, frame.ph)
  if (!spine) return null
  const tight = refineEdges(frame.data, frame.pw, frame.ph, spine)
  const initial: Quad = [
    { x: tight.x, y: tight.y },
    { x: tight.x + tight.w, y: tight.y },
    { x: tight.x + tight.w, y: tight.y + tight.h },
    { x: tight.x, y: tight.y + tight.h },
  ]
  const snapped = refineQuad(frame.data, frame.pw, frame.ph, initial)
  const quad = snapped.map((p) => ({
    x: frame.ox + p.x / frame.scale,
    y: frame.oy + p.y / frame.scale,
  })) as Quad
  return regionFromQuad(quad, tight.score)
}

/**
 * Finds the book as the main subject of the photo with a 4.6 MB saliency
 * model. Unlike text detection it does not care whether the spine has text,
 * which is what makes it reliable on plain or decorative spines. The mask is
 * squashed to the model's square input, fitted to a tilted quad in mask pixels
 * and then snapped to the real edges of the scan area.
 */
export async function detectBook(
  source: CanvasImageSource,
  width: number,
  height: number,
  area?: Area,
  model: DetectModel = 'balanced',
): Promise<Region | null> {
  if (width < 1 || height < 1) return null
  const profile = PROFILES[model]
  const { ox, oy, sw, sh } = scanArea(width, height, area)
  const canvas = document.createElement('canvas')
  canvas.width = SALIENCY_SIZE
  canvas.height = SALIENCY_SIZE
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, SALIENCY_SIZE, SALIENCY_SIZE)
  ctx.drawImage(source, ox, oy, sw, sh, 0, 0, SALIENCY_SIZE, SALIENCY_SIZE)
  const data = ctx.getImageData(0, 0, SALIENCY_SIZE, SALIENCY_SIZE).data
  const plane = SALIENCY_SIZE * SALIENCY_SIZE
  const input = new Float32Array(3 * plane)
  for (let i = 0; i < plane; i++) {
    for (let c = 0; c < 3; c++) input[c * plane + i] = (data[i * 4 + c] / 255 - MEAN[c]) / STD[c]
  }
  const ortSession = await saliency()
  const outputs = await runExclusive(() =>
    ortSession.run({
      [ortSession.inputNames[0]]: new ort.Tensor('float32', input, [
        1,
        3,
        SALIENCY_SIZE,
        SALIENCY_SIZE,
      ]),
    }),
  )
  const sal = outputs[ortSession.outputNames[0]].data as Float32Array
  // U2Netp ends in a sigmoid: keep the raw probability. Min-max stretching
  // used to turn the faint sigmoid tail into a full mask when no subject was
  // present, which made a wall or a table look like a book.
  const mask = new Uint8Array(sal.length)
  for (let i = 0; i < sal.length; i++) {
    mask[i] = Math.min(255, Math.max(0, Math.round(sal[i] * 255)))
  }
  const found = maskQuad(mask, SALIENCY_SIZE, SALIENCY_SIZE)
  if (!found) return null
  // A mask covering everything (a wall) or almost nothing is not a book.
  const share = found.area / plane
  if (share < 0.01 || share > 0.9) return null
  const edge = loadAreaFrame(source, width, height, area, profile.edgeSide)
  let quad: Quad
  if (edge) {
    const toEdge = (p: { x: number; y: number }) => ({
      x: (p.x / SALIENCY_SIZE) * edge.w,
      y: (p.y / SALIENCY_SIZE) * edge.h,
    })
    const rough = found.quad.map(toEdge) as Quad
    const snapped = refineQuad(edge.data, edge.w, edge.h, rough)
    quad = snapped.map((p) => ({
      x: edge.ox + (p.x * edge.sw) / edge.w,
      y: edge.oy + (p.y * edge.sh) / edge.h,
    })) as Quad
  } else {
    quad = found.quad.map((p) => ({
      x: ox + (p.x / SALIENCY_SIZE) * sw,
      y: oy + (p.y / SALIENCY_SIZE) * sh,
    })) as Quad
  }
  return regionFromQuad(quad, 255)
}

/**
 * Finds the book (cover or spine) with our own Apache-2.0 RTMDet-R-tiny model
 * trained on covers, spines and their surroundings. The aimed area is
 * letterboxed to 640x640 (grey padding), decoded to oriented boxes and NMS'd
 * in `engine/rtmdet.ts`; the strongest box is then lightly snapped to the
 * photo's colour edges so a perspective cover still becomes a tight
 * quadrilateral.
 */
export async function detectSivuBook(
  source: CanvasImageSource,
  width: number,
  height: number,
  area?: Area,
  edgeSide = 720,
): Promise<Region | null> {
  if (width < 1 || height < 1) return null
  const { ox, oy, sw, sh } = scanArea(width, height, area)
  const scale = Math.min(SIVU_SIZE / sw, SIVU_SIZE / sh)
  const w = Math.max(1, Math.round(sw * scale))
  const h = Math.max(1, Math.round(sh * scale))
  const padX = Math.floor((SIVU_SIZE - w) / 2)
  const padY = Math.floor((SIVU_SIZE - h) / 2)
  const canvas = document.createElement('canvas')
  canvas.width = SIVU_SIZE
  canvas.height = SIVU_SIZE
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.fillStyle = `rgb(${SIVU_PAD},${SIVU_PAD},${SIVU_PAD})`
  ctx.fillRect(0, 0, SIVU_SIZE, SIVU_SIZE)
  ctx.drawImage(source, ox, oy, sw, sh, padX, padY, w, h)
  const data = ctx.getImageData(0, 0, SIVU_SIZE, SIVU_SIZE).data
  const plane = SIVU_SIZE * SIVU_SIZE
  const input = new Float32Array(3 * plane)
  const [bMean, gMean, rMean] = RTMDET_MEAN_BGR
  const [bStd, gStd, rStd] = RTMDET_STD_BGR
  for (let i = 0; i < plane; i++) {
    const p = i * 4
    input[i] = (data[p + 2] - bMean) / bStd
    input[plane + i] = (data[p + 1] - gMean) / gStd
    input[2 * plane + i] = (data[p] - rMean) / rStd
  }
  const ortSession = await sivu()
  const outputs = await runExclusive(() =>
    ortSession.run({
      [ortSession.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SIVU_SIZE, SIVU_SIZE]),
    }),
  )
  const out = outputs[ortSession.outputNames[0]]
  const detections = decodeRtmdet(out.data as Float32Array, out.dims as number[], {
    confThreshold: 0.25,
    iouThreshold: 0.45,
    maxDetections: 10,
    // The source is drawn inside the letterbox at (padX, padY, w, h).
    bounds: { x: padX, y: padY, width: w, height: h },
  })
  if (detections.length === 0) return null
  const best = detections[0]
  const toSource = (p: { x: number; y: number }) => ({
    x: ox + (p.x - padX) / scale,
    y: oy + (p.y - padY) / scale,
  })
  const rough = best.quad.map(toSource) as Quad
  const score = Math.round(best.confidence * 255)
  const edge = loadAreaFrame(source, width, height, area, edgeSide)
  if (!edge) return regionFromQuad(rough, score)
  const toEdge = (p: { x: number; y: number }) => ({
    x: ((p.x - ox) / sw) * edge.w,
    y: ((p.y - oy) / sh) * edge.h,
  })
  const snapped = refineQuad(edge.data, edge.w, edge.h, rough.map(toEdge) as Quad, 0.4)
  const back = snapped.map((p) => ({
    x: ox + (p.x / edge.w) * sw,
    y: oy + (p.y / edge.h) * sh,
  })) as Quad
  return regionFromQuad(back, score)
}

// --- text recognition ------------------------------------------------------

interface HorizontalFrame {
  canvas: HTMLCanvasElement
  width: number
  height: number
}

/**
 * Spines carry text rotated along their height: rotating a vertical spine a
 * quarter turn puts its lines horizontal, which is what both the text detector
 * and the recognizer are trained on. Covers are portrait too but their lines
 * are already horizontal, so they skip the rotation. The recognizer then tries
 * each line in both 0 and 180 degrees, so the reading direction does not matter.
 */
function frameCanvas(
  source: CanvasImageSource,
  width: number,
  height: number,
  rotateTall: boolean,
): HorizontalFrame {
  if (!rotateTall || height <= width * 1.15) {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d')?.drawImage(source, 0, 0, width, height)
    return { canvas, width, height }
  }
  const canvas = document.createElement('canvas')
  canvas.width = height
  canvas.height = width
  const ctx = canvas.getContext('2d')
  if (!ctx) return { canvas, width: height, height: width }
  ctx.translate(height / 2, width / 2)
  ctx.rotate(Math.PI / 2)
  ctx.drawImage(source, -width / 2, -height / 2)
  return { canvas, width: height, height: width }
}

function cropCanvas(
  source: CanvasImageSource,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
): HTMLCanvasElement | null {
  if (sw < 1 || sh < 1) return null
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(sw)
  canvas.height = Math.round(sh)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
  return canvas
}

/** Resizes a line crop to the recognizer height and packs it as CHW RGB. */
function recInput(crop: HTMLCanvasElement, rotate180: boolean): ort.Tensor | null {
  const cw = crop.width
  const ch = crop.height
  if (cw < 1 || ch < 1) return null
  const scale = Math.min(REC_HEIGHT / ch, REC_MAX_WIDTH / cw)
  const tw = Math.max(1, Math.round(cw * scale))
  const th = Math.max(1, Math.round(ch * scale))
  const canvas = document.createElement('canvas')
  canvas.width = tw
  canvas.height = th
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, tw, th)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  if (rotate180) {
    ctx.translate(tw / 2, th / 2)
    ctx.rotate(Math.PI)
    ctx.drawImage(crop, -tw / 2, -th / 2, tw, th)
  } else {
    ctx.drawImage(crop, 0, 0, tw, th)
  }
  const pixels = ctx.getImageData(0, 0, tw, th).data
  const padW = Math.max(8, Math.ceil(tw / 8) * 8)
  const plane = REC_HEIGHT * padW
  const input = new Float32Array(3 * plane)
  const oy = Math.trunc((REC_HEIGHT - th) / 2)
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const src = (y * tw + x) * 4
      const dst = (oy + y) * padW + x
      // The recognizer expects RGB channels normalized to [-1, 1].
      input[dst] = pixels[src] / 127.5 - 1
      input[plane + dst] = pixels[src + 1] / 127.5 - 1
      input[2 * plane + dst] = pixels[src + 2] / 127.5 - 1
    }
  }
  return new ort.Tensor('float32', input, [1, 3, REC_HEIGHT, padW])
}

async function recognizeCrop(
  crop: HTMLCanvasElement,
  rotate180: boolean,
  session: ort.InferenceSession,
  dict: string[],
): Promise<CtcResult> {
  const tensor = recInput(crop, rotate180)
  if (!tensor) return { text: '', confidence: 0 }
  const outputs = await runExclusive(() => session.run({ [session.inputNames[0]]: tensor }))
  const output = outputs[session.outputNames[0]]
  const dims = output.dims as number[]
  if (dims.length !== 3) return { text: '', confidence: 0 }
  return ctcDecode(output.data as Float32Array, dims[1], dims[2], dict)
}

function textScore(result: CtcResult): number {
  return result.confidence + Math.min(result.text.length, 24) * 0.001
}

async function recognizeLine(
  frame: HorizontalFrame,
  box: Region,
  session: ort.InferenceSession,
  dict: string[],
): Promise<RecognizedLine | null> {
  const padX = Math.max(2, Math.round(box.h * 0.08))
  const padY = Math.max(2, Math.round(box.h * 0.18))
  const sx = Math.max(0, Math.floor(box.x - padX))
  const sy = Math.max(0, Math.floor(box.y - padY))
  const ex = Math.min(frame.width, Math.ceil(box.x + box.w + padX))
  const ey = Math.min(frame.height, Math.ceil(box.y + box.h + padY))
  const crop = cropCanvas(frame.canvas, sx, sy, ex - sx, ey - sy)
  if (!crop) return null
  const [normal, flipped] = await Promise.all([
    recognizeCrop(crop, false, session, dict),
    recognizeCrop(crop, true, session, dict),
  ])
  const best = textScore(flipped) > textScore(normal) ? flipped : normal
  if (!best.text) return null
  return {
    text: best.text,
    confidence: best.confidence,
    fontSize: box.h,
  }
}

/** How hard to work on recognition: tiny only, cascade, or small first. */
export type OcrQuality = 'fast' | 'auto' | 'quality'

export interface RecognizeOptions {
  quality?: OcrQuality
}

async function recognizeFrame(
  source: CanvasImageSource,
  width: number,
  height: number,
  rotateTall: boolean,
  options?: RecognizeOptions,
): Promise<SpineRead | null> {
  if (width < 1 || height < 1) return null
  const frame = frameCanvas(source, width, height, rotateTall)
  const regions = await detectTextRegions(frame.canvas, frame.width, frame.height)
  const boxes = selectTextBoxes(regions, 8)
  if (!boxes.length) return null
  const dict = await dictionary()
  const run = async (kind: RecognizerKind): Promise<SpineRead | null> => {
    const session = await recognizer(kind)
    const lines: RecognizedLine[] = []
    for (const box of boxes) {
      const line = await recognizeLine(frame, box, session, dict).catch(() => null)
      if (line) lines.push(line)
    }
    return parseSpineRead(lines)
  }
  const quality = options?.quality ?? 'auto'
  if (quality === 'quality') {
    try {
      const read = await run('small')
      if (read) return read
    } catch {
      // Fall back to the tiny model below.
    }
    return run('tiny')
  }
  const fast = await run('tiny')
  if (quality === 'fast' || (fast && fast.confidence >= QUALITY_CASCADE_CONFIDENCE)) return fast
  try {
    const better = await run('small')
    return pickBetterRead(fast, better)
  } catch {
    // The small model is optional; keep the fast read when it cannot load.
    return fast
  }
}

/**
 * Recognizes the title/author printed on a straightened spine photo. Rotates
 * tall spines a quarter turn so their lines become horizontal. By default the
 * tiny model runs first and the small model is tried only when the fast read
 * is missing or low-confidence. Works fully on-device; returns null when no
 * readable text is found or the models cannot load, so the manual path always
 * stays available.
 */
export function recognizeSpine(
  source: CanvasImageSource,
  width: number,
  height: number,
  options?: RecognizeOptions,
): Promise<SpineRead | null> {
  return recognizeFrame(source, width, height, true, options)
}

/**
 * Recognizes the title/author on a cover photo without rotating it: covers are
 * portrait too, but their text lines are already horizontal.
 */
export function recognizeCover(
  source: CanvasImageSource,
  width: number,
  height: number,
  options?: RecognizeOptions,
): Promise<SpineRead | null> {
  return recognizeFrame(source, width, height, false, options)
}
