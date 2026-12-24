/**
 * Anisotropic prefilter for the thin front-cover edge of a shelf book.
 *
 * The shelf camera turns each standing book slightly, so its front cover is
 * seen almost edge-on: a ~100 px wide cover image is projected into ~10 CSS px
 * while staying ~100 px tall. CSS 3D compositing samples layers with bilinear
 * filtering only (no anisotropic filtering, no mipmaps), so the high-frequency
 * cover art aliases into a staircase and shimmers while books move.
 *
 * We bake a tiny strip that already has the projected width, averaging the
 * cover across its width only (the anisotropic part) and keeping full vertical
 * resolution. The strip is then stretched across the 3D face by CSS; because
 * its texture resolution matches the final on-screen width, bilinear sampling
 * stays smooth during animations and dragging.
 */

import { SHELF_TURN_DEG } from './shelf'

export { SHELF_TURN_DEG }

export interface CoverStripBox {
  /** Cover width in CSS px (book cover depth). */
  width: number
  /** Cover height in CSS px. */
  height: number
}

export interface CoverStripSize {
  width: number
  height: number
}

export interface CoverCrop {
  sx: number
  sy: number
  sw: number
  sh: number
}

/**
 * Keep two texels per projected physical pixel. A 1:1 strip removes every
 * trace of stair-stepping but averages the cover into an unreadable smear at
 * ~10 CSS px; 2x still downsamples gently with bilinear filtering (no visible
 * shimmer) while preserving the cover-art pattern.
 */
const STRIP_OVERSAMPLE = 2

/** Pixel size of the prefiltered strip for a cover box and turn angle. */
export function coverStripSize(box: CoverStripBox, turnDeg: number, dpr = 1): CoverStripSize {
  const projected = Math.max(1, box.width * Math.sin((Math.abs(turnDeg) * Math.PI) / 180))
  const scale = Number.isFinite(dpr) ? Math.max(1, Math.min(3, dpr)) : 1
  return {
    width: Math.max(1, Math.ceil(projected * scale * STRIP_OVERSAMPLE)),
    height: Math.max(1, Math.ceil(box.height * scale)),
  }
}

/** Centered source crop that matches CSS `object-fit: cover` for the box. */
export function coverCrop(
  naturalWidth: number,
  naturalHeight: number,
  box: CoverStripBox,
): CoverCrop {
  if (!naturalWidth || !naturalHeight || !box.width || !box.height) {
    return { sx: 0, sy: 0, sw: 0, sh: 0 }
  }
  const boxAspect = box.width / box.height
  const imageAspect = naturalWidth / naturalHeight
  if (imageAspect > boxAspect) {
    const sw = naturalHeight * boxAspect
    return { sx: (naturalWidth - sw) / 2, sy: 0, sw, sh: naturalHeight }
  }
  const sh = naturalWidth / boxAspect
  return { sx: 0, sy: (naturalHeight - sh) / 2, sw: naturalWidth, sh }
}

function createCanvas(width: number, height: number): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

function drawCanvas(
  source: CanvasImageSource,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  width: number,
  height: number,
): HTMLCanvasElement | null {
  const canvas = createCanvas(width, height)
  if (!canvas) return null
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, width, height)
  return canvas
}

/**
 * Build the prefiltered strip data URL, or null when the environment cannot
 * decode/draw images (jsdom in tests) or the canvas is tainted.
 */
export async function coverStrip(
  source: string,
  box: CoverStripBox,
  turnDeg: number,
  dpr = 1,
): Promise<string | null> {
  if (
    !source ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined' ||
    typeof HTMLCanvasElement === 'undefined'
  ) {
    return null
  }
  try {
    const img = new Image()
    img.src = source
    // jsdom exposes an Image without decode(); real browsers don't.
    if (typeof img.decode !== 'function') return null
    await img.decode().catch(() => undefined)
    if (!img.naturalWidth || !img.naturalHeight) return null

    const size = coverStripSize(box, turnDeg, dpr)
    const crop = coverCrop(img.naturalWidth, img.naturalHeight, box)
    if (!crop.sw || !crop.sh) return null

    // First bring the cover-cropped source down to the strip height while
    // keeping its natural aspect, then halve only the width until it reaches
    // the target. Each halving is a bilinear 2x average across the width:
    // a cheap anisotropic/box filter that leaves the height untouched.
    const startWidth = Math.max(
      size.width,
      Math.min(2048, Math.round(crop.sw * (size.height / crop.sh))),
    )
    let strip = drawCanvas(img, crop.sx, crop.sy, crop.sw, crop.sh, startWidth, size.height)
    if (!strip) return null
    let currentWidth = startWidth
    while (currentWidth > size.width * 2) {
      const nextWidth = Math.max(size.width, Math.ceil(currentWidth / 2))
      const next = drawCanvas(strip, 0, 0, currentWidth, size.height, nextWidth, size.height)
      if (!next) return null
      strip = next
      currentWidth = nextWidth
    }
    if (currentWidth !== size.width) {
      const final = drawCanvas(strip, 0, 0, currentWidth, size.height, size.width, size.height)
      if (!final) return null
      strip = final
    }
    // Lossless keeps the few horizontal columns crisp; JPEG would blur them
    // further at this tiny width.
    return strip.toDataURL('image/png')
  } catch {
    return null
  }
}

interface StripCacheEntry {
  value?: string
  pending?: Promise<string | null>
}

/** Small in-memory LRU-ish cache: strips are derived, never persisted. */
const MAX_CACHED_COVERS = 80
const stripCache = new Map<string, Map<string, StripCacheEntry>>()
/** Strip jobs still being generated, observed by the boot splash. */
const pendingStrips = new Set<Promise<string | null>>()

function stripKey(box: CoverStripBox, turnDeg: number, dpr: number): string {
  const scale = Number.isFinite(dpr) ? Math.max(1, Math.min(3, dpr)) : 1
  return `${box.width}x${box.height}@${turnDeg}@${scale}`
}

function cacheEntry(
  source: string,
  box: CoverStripBox,
  turnDeg: number,
  dpr: number,
): StripCacheEntry {
  let byKey = stripCache.get(source)
  if (!byKey) {
    byKey = new Map()
    stripCache.set(source, byKey)
    while (stripCache.size > MAX_CACHED_COVERS) {
      const oldest = stripCache.keys().next().value
      if (oldest === undefined) break
      stripCache.delete(oldest)
    }
  }
  const key = stripKey(box, turnDeg, dpr)
  let entry = byKey.get(key)
  if (!entry) {
    entry = {}
    byKey.set(key, entry)
  }
  return entry
}

/** Resolved strip for a cover, available synchronously for shared/remounted views. */
export function peekCoverStrip(
  source: string | undefined,
  box: CoverStripBox,
  turnDeg: number,
  dpr = 1,
): string | null {
  if (!source) return null
  return stripCache.get(source)?.get(stripKey(box, turnDeg, dpr))?.value ?? null
}

/**
 * Shared, deduplicated strip for a cover. The shelf copy and the drag ghost
 * have the same cover box, so they reuse one cached strip (and one in-flight
 * generation) instead of swapping to differently rendered images mid-drag.
 */
export function loadCoverStrip(
  source: string,
  box: CoverStripBox,
  turnDeg: number,
  dpr = 1,
): Promise<string | null> {
  if (!source) return Promise.resolve(null)
  const entry = cacheEntry(source, box, turnDeg, dpr)
  if (entry.value) return Promise.resolve(entry.value)
  if (entry.pending) return entry.pending
  let job: Promise<string | null>
  job = coverStrip(source, box, turnDeg, dpr)
    .then((strip) => {
      if (entry.pending === job) entry.pending = undefined
      if (strip) entry.value = strip
      return strip
    })
    .finally(() => {
      pendingStrips.delete(job)
    })
  entry.pending = job
  pendingStrips.add(job)
  return job
}

/**
 * Wait until every in-flight cover strip settles, up to `timeoutMs`. Used on
 * cold start so the shelf is revealed with its prefiltered cover edges ready
 * instead of swapping images once the splash fades away.
 */
export async function waitForCoverStrips(timeoutMs = 3000): Promise<void> {
  if (!pendingStrips.size) return
  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(
      () => {
        timedOut = true
        resolve()
      },
      Math.max(0, timeoutMs),
    )
  })
  while (pendingStrips.size && !timedOut) {
    await Promise.race([Promise.allSettled([...pendingStrips]), deadline])
  }
  if (timer !== undefined) clearTimeout(timer)
}
