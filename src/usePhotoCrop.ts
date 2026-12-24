import { computed, reactive, ref } from 'vue'
import { REFINE_MARGIN, fitsAim } from './detection'
import type { Rect } from './engine/detect'
import { enhanceImage } from './engine/enhance'
import { expandArea } from './engine/spine'
import { detectForCrop } from './scanCropDetect'
import type { DetectModel } from './types'
import type { Region } from './engine/spine'
import {
  isConvexQuad,
  lerpQuad,
  quadArea,
  quadBounds,
  quadSize,
  regionToQuad,
  warpQuad,
  type Point,
  type Quad,
} from './warp'

/**
 * Default scan aim: a narrow upright frame in the middle of the photo, where
 * a spine is lined up in the camera preview.
 */
export const AIM_QUAD: Quad = [
  { x: 0.3, y: 0.03 },
  { x: 0.7, y: 0.03 },
  { x: 0.7, y: 0.97 },
  { x: 0.3, y: 0.97 },
]

/** Default scan aim when a front or back cover is lined up with the frame. */
export const COVER_AIM_QUAD: Quad = [
  { x: 0.2, y: 0.05 },
  { x: 0.8, y: 0.05 },
  { x: 0.8, y: 0.95 },
  { x: 0.2, y: 0.95 },
]

/**
 * Starting bounds when a photo is picked from the gallery: nearly the whole
 * image stays selected until the detector or the user tightens the corners.
 */
export const FULL_PHOTO_QUAD: Quad = [
  { x: 0.05, y: 0.04 },
  { x: 0.95, y: 0.04 },
  { x: 0.95, y: 0.96 },
  { x: 0.05, y: 0.96 },
]

export interface CroppedPhoto {
  dataUrl: string
  canvas: HTMLCanvasElement
  width: number
  height: number
}

function cloneQuad(quad: Quad): Quad {
  return quad.map((p) => ({ ...p })) as Quad
}

/**
 * Crop editor state shared by scanning and photo replacement: four free
 * corners (shares of the photo), ONNX refinement anchored to an optional aim,
 * manual corner dragging, and perspective straightening with photo
 * normalization.
 */
type CropDetector = (
  model: DetectModel,
  source: CanvasImageSource,
  width: number,
  height: number,
  area?: { x: number; y: number; w: number; h: number },
) => Promise<Region | null>

export function usePhotoCrop(
  model: () => DetectModel,
  initial: Quad = AIM_QUAD,
  detect: CropDetector = detectForCrop,
) {
  const corners = reactive<Quad>(cloneQuad(initial)) as Quad
  const refining = ref(false)
  // A user drag always wins: the late model result is dropped after one.
  let touched = false
  let generation = 0
  let tween: number | null = null

  function cancelTween() {
    if (tween !== null) cancelAnimationFrame(tween)
    tween = null
  }

  function copyQuad(quad: Quad) {
    for (let i = 0; i < 4; i++) corners[i] = { ...quad[i] }
  }

  /** Clears the corners back to `quad` (or the default) and drops late detections. */
  function reset(quad: Quad = initial) {
    generation++
    touched = false
    refining.value = false
    cancelTween()
    copyQuad(quad)
  }

  /** Leaving the crop screen: stop animation and ignore in-flight detection. */
  function abort() {
    generation++
    refining.value = false
    cancelTween()
  }

  /** Puts the four corners on an axis-aligned rect (share of the photo). */
  function setCrop(rect: Rect) {
    corners[0] = { x: rect.x, y: rect.y }
    corners[1] = { x: rect.x + rect.w, y: rect.y }
    corners[2] = { x: rect.x + rect.w, y: rect.y + rect.h }
    corners[3] = { x: rect.x, y: rect.y + rect.h }
  }

  function animateQuad(target: Quad) {
    cancelTween()
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      copyQuad(target)
      return
    }
    const from = cloneQuad(corners)
    const start = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 260)
      copyQuad(lerpQuad(from, target, t))
      tween = t < 1 ? requestAnimationFrame(step) : null
    }
    tween = requestAnimationFrame(step)
  }

  /**
   * Runs the ONNX detector, optionally only over the aim grown by a margin,
   * and glides the corners onto the found quad. A manual drag or a newer
   * reset/crop cancels the late result.
   */
  async function refine(
    source: CanvasImageSource,
    width: number,
    height: number,
    aim?: Rect,
  ): Promise<void> {
    const gen = generation
    refining.value = true
    const area = aim ? expandArea(aim, REFINE_MARGIN) : undefined
    try {
      const found = await detect(model(), source, width, height, area)
      if (gen !== generation || touched || !found) return
      const target = regionToQuad(found, width, height)
      // A subject elsewhere in the photo (a face next to the spine) must not
      // pull the crop off the outline the user aimed at.
      if (aim && !fitsAim(quadBounds(target), aim, REFINE_MARGIN)) return
      animateQuad(target)
    } catch {
      // Best effort: the heuristic crop stays when the model cannot load.
    } finally {
      if (gen === generation) refining.value = false
    }
  }

  const polygonPoints = computed(() => corners.map((p) => `${p.x},${p.y}`).join(' '))
  // Outer rectangle plus the quad, filled with the even-odd rule so the quad
  // stays clear and only the rest is dimmed.
  const overlayPath = computed(
    () => `M0 0 H1 V1 H0 Z M${corners.map((p) => `${p.x} ${p.y}`).join(' L')} Z`,
  )
  const cropValid = computed(() => isConvexQuad(corners) && quadArea(corners) > 0.005)

  let handleDrag: {
    index: number
    startX: number
    startY: number
    origin: Point
    bounds: DOMRect
  } | null = null

  function onHandleDown(event: PointerEvent, index: number) {
    event.preventDefault()
    touched = true
    cancelTween()
    const stage = (event.currentTarget as HTMLElement).closest('.crop__stage') as HTMLElement | null
    if (!stage) return
    handleDrag = {
      index,
      startX: event.clientX,
      startY: event.clientY,
      origin: { ...corners[index] },
      bounds: stage.getBoundingClientRect(),
    }
    window.addEventListener('pointermove', onHandleMove)
    window.addEventListener('pointerup', onHandleUp, { once: true })
    window.addEventListener('pointercancel', onHandleUp, { once: true })
  }

  function onHandleMove(event: PointerEvent) {
    if (!handleDrag) return
    const { index, origin, startX, startY, bounds } = handleDrag
    const clamp = (v: number) => Math.min(1, Math.max(0, v))
    corners[index] = {
      x: clamp(origin.x + (event.clientX - startX) / bounds.width),
      y: clamp(origin.y + (event.clientY - startY) / bounds.height),
    }
  }

  function onHandleUp() {
    window.removeEventListener('pointermove', onHandleMove)
    window.removeEventListener('pointerup', onHandleUp)
    window.removeEventListener('pointercancel', onHandleUp)
    handleDrag = null
  }

  /** Warps the chosen quad into an upright, normalized image data URL. */
  async function cropPhoto(photo: string): Promise<CroppedPhoto | null> {
    if (!cropValid.value) return null
    cancelTween()
    const img = new Image()
    img.src = photo
    await img.decode().catch(() => undefined)
    const width = img.naturalWidth
    const height = img.naturalHeight
    if (!width || !height) return null
    const source = document.createElement('canvas')
    source.width = width
    source.height = height
    const sourceCtx = source.getContext('2d', { willReadFrequently: true })
    if (!sourceCtx) return null
    sourceCtx.drawImage(img, 0, 0)
    const pixels = sourceCtx.getImageData(0, 0, width, height)
    // quadSize takes corners in shares of the photo, warpQuad in photo pixels.
    const size = quadSize(corners, width, height)
    const quad: Quad = [
      { x: corners[0].x * width, y: corners[0].y * height },
      { x: corners[1].x * width, y: corners[1].y * height },
      { x: corners[2].x * width, y: corners[2].y * height },
      { x: corners[3].x * width, y: corners[3].y * height },
    ]
    const warped = warpQuad(pixels.data, width, height, quad, size.width, size.height)
    // Flatten glare/uneven light and stretch contrast before the photo is used
    // for OCR or stored as a spine/cover texture.
    const enhanced = enhanceImage(warped, size.width, size.height)
    const pixelsOut = enhanced.length === warped.length ? enhanced : warped
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.putImageData(new ImageData(pixelsOut, size.width, size.height), 0, 0)
    return {
      dataUrl: canvas.toDataURL('image/jpeg', 0.92),
      canvas,
      width: size.width,
      height: size.height,
    }
  }

  return {
    corners,
    refining,
    polygonPoints,
    overlayPath,
    cropValid,
    reset,
    abort,
    setCrop,
    refine,
    cropPhoto,
    onHandleDown,
  }
}
