// Cross-side brightness and white-balance alignment for a book's scanned
// faces. Front, spine and back are separate photos taken under different
// light, so even after per-photo restoration they can end up with visibly
// different brightness or colour cast (very obvious in the flat UV preview).
// This module compares a robust midtone luma and the colour of bright neutral
// pixels on each side and applies a bounded linear gain so the set matches.

import { decodeImage, fitWithin } from './imageFile'

/** Longest side of the tiny copy used for statistics. */
const STATS_SIDE = 160
/** Longest side of a re-encoded side. */
const MAX_SIDE = 1280
/** Pixels outside this luma range are clipped ink/glare, not exposure. */
const DARK_LIMIT = 16
const LIGHT_LIMIT = 240
/** Bright, low-saturation pixels used as a grey/white reference. */
const NEUTRAL_MIN_LUMA = 140
const NEUTRAL_MAX_CHROMA = 0.22
/** Bounded gains keep genuine design colour differences from being erased. */
const LUMA_GAIN_MIN = 0.8
const LUMA_GAIN_MAX = 1.25
const COLOR_GAIN_MIN = 0.9
const COLOR_GAIN_MAX = 1.1
/** Below these differences the side is left untouched (no JPEG re-encode). */
const LUMA_EPSILON = 0.02
const COLOR_EPSILON = 0.015

export type SideKey = 'cover' | 'coverBack' | 'spine'
export type SidePhotos = Partial<Record<SideKey, string>>

export interface SideStats {
  /** Median luma of non-clipped pixels, 0..255; 0 means unusable. */
  luma: number
  /** Mean RGB ratios of bright neutral pixels (average 1), or null when absent. */
  cast: [number, number, number] | null
  /** Number of pixels sampled. */
  samples: number
}

export interface SideGain {
  luma: number
  color: [number, number, number]
  identity: boolean
}

interface Target {
  luma: number
  cast: [number, number, number] | null
}

interface LoadedSide {
  image: HTMLImageElement
  stats: SideStats
}

function luma(r: number, g: number, b: number): number {
  return Math.trunc((r * 77 + g * 150 + b * 29) / 256)
}

function clamp(value: number, lo: number, hi: number): number {
  return value < lo ? lo : value > hi ? hi : value
}

function clampByte(value: number): number {
  return value < 0 ? 0 : value > 255 ? 255 : Math.round(value)
}

function medianHist(hist: Uint32Array, count: number): number {
  const half = Math.ceil(count / 2)
  let sum = 0
  for (let v = 0; v < 256; v++) {
    sum += hist[v]
    if (sum >= half) return v
  }
  return 255
}

/**
 * Measures a side's exposure (robust midtone luma) and, when it has enough
 * bright neutral pixels, its white-balance cast.
 */
export function measureSide(rgba: ArrayLike<number>, width: number, height: number): SideStats {
  const n = width * height
  if (width < 1 || height < 1 || rgba.length < n * 4) {
    return { luma: 0, cast: null, samples: 0 }
  }
  const hist = new Uint32Array(256)
  let count = 0
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const y = luma(rgba[j], rgba[j + 1], rgba[j + 2])
    if (y >= DARK_LIMIT && y <= LIGHT_LIMIT) {
      hist[y]++
      count++
    }
  }
  if (count < Math.max(1, Math.round(n * 0.05))) {
    hist.fill(0)
    count = n
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      hist[luma(rgba[j], rgba[j + 1], rgba[j + 2])]++
    }
  }
  const lumaMed = medianHist(hist, count)

  let nr = 0
  let ng = 0
  let nb = 0
  let neutral = 0
  const minY = Math.max(lumaMed, NEUTRAL_MIN_LUMA)
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const r = rgba[j]
    const g = rgba[j + 1]
    const b = rgba[j + 2]
    if (luma(r, g, b) < minY) continue
    const max = Math.max(r, g, b)
    if (max <= 0) continue
    const min = Math.min(r, g, b)
    if ((max - min) / max > NEUTRAL_MAX_CHROMA) continue
    nr += r
    ng += g
    nb += b
    neutral++
  }
  let cast: [number, number, number] | null = null
  if (neutral >= Math.max(8, Math.round(n * 0.001))) {
    const sum = nr + ng + nb
    if (sum > 0) cast = [(nr * 3) / sum, (ng * 3) / sum, (nb * 3) / sum]
  }
  return { luma: lumaMed, cast, samples: n }
}

function buildTarget(stats: SideStats[]): Target | null {
  const usable = stats.filter((side) => side.luma > 0 && side.samples > 0)
  if (!usable.length) return null
  const luma = usable.reduce((sum, side) => sum + side.luma, 0) / usable.length
  const castSides = usable.filter(
    (side): side is SideStats & { cast: [number, number, number] } => side.cast !== null,
  )
  let cast: [number, number, number] | null = null
  if (castSides.length) {
    const sum: [number, number, number] = [0, 0, 0]
    for (const side of castSides) {
      const value = side.cast
      sum[0] += value[0]
      sum[1] += value[1]
      sum[2] += value[2]
    }
    cast = [sum[0] / castSides.length, sum[1] / castSides.length, sum[2] / castSides.length]
  }
  return { luma, cast }
}

export function gainFor(stats: SideStats, target: Target): SideGain {
  if (stats.luma <= 0 || stats.samples <= 0) {
    return { luma: 1, color: [1, 1, 1], identity: true }
  }
  const lumaGain = clamp(target.luma / stats.luma, LUMA_GAIN_MIN, LUMA_GAIN_MAX)
  let color: [number, number, number] = [1, 1, 1]
  if (stats.cast && target.cast) {
    let r = target.cast[0] / stats.cast[0]
    let g = target.cast[1] / stats.cast[1]
    let b = target.cast[2] / stats.cast[2]
    // Normalise the colour gain to neutral luma so exposure is controlled only
    // by lumaGain, then clamp its strength.
    const l = (r * 77 + g * 150 + b * 29) / 256
    if (l > 0) {
      r /= l
      g /= l
      b /= l
    }
    color = [
      clamp(r, COLOR_GAIN_MIN, COLOR_GAIN_MAX),
      clamp(g, COLOR_GAIN_MIN, COLOR_GAIN_MAX),
      clamp(b, COLOR_GAIN_MIN, COLOR_GAIN_MAX),
    ]
  }
  const identity =
    Math.abs(lumaGain - 1) < LUMA_EPSILON &&
    Math.abs(color[0] - 1) < COLOR_EPSILON &&
    Math.abs(color[1] - 1) < COLOR_EPSILON &&
    Math.abs(color[2] - 1) < COLOR_EPSILON
  return { luma: lumaGain, color, identity }
}

/** Mutual gains for a set of sides: every usable side moves toward their mean. */
export function harmonizationGains(stats: SideStats[]): SideGain[] {
  const target = buildTarget(stats)
  if (!target) return stats.map(() => ({ luma: 1, color: [1, 1, 1], identity: true }))
  return stats.map((side) => gainFor(side, target))
}

/** Applies a linear RGB gain to full-resolution RGBA pixels. */
export function applyGain(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  gain: SideGain,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4)
  const rMul = gain.luma * gain.color[0]
  const gMul = gain.luma * gain.color[1]
  const bMul = gain.luma * gain.color[2]
  for (let i = 0, j = 0; i < width * height; i++, j += 4) {
    out[j] = clampByte(rgba[j] * rMul)
    out[j + 1] = clampByte(rgba[j + 1] * gMul)
    out[j + 2] = clampByte(rgba[j + 2] * bMul)
    out[j + 3] = rgba[j + 3]
  }
  return out
}

async function loadSide(dataUrl: string | undefined): Promise<LoadedSide | null> {
  if (!dataUrl) return null
  try {
    const image = await decodeImage(dataUrl)
    if (!image || !image.naturalWidth || !image.naturalHeight) return null
    const size = fitWithin(image.naturalWidth, image.naturalHeight, STATS_SIDE)
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) return null
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, size.width, size.height)
    const pixels = context.getImageData(0, 0, size.width, size.height).data
    return { image, stats: measureSide(pixels, size.width, size.height) }
  } catch {
    return null
  }
}

async function encodeSide(side: LoadedSide, gain: SideGain): Promise<string | null> {
  try {
    const size = fitWithin(side.image.naturalWidth, side.image.naturalHeight, MAX_SIDE)
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) return null
    context.drawImage(side.image, 0, 0, size.width, size.height)
    const pixels = context.getImageData(0, 0, size.width, size.height).data
    const adjusted = applyGain(pixels, size.width, size.height, gain)
    context.putImageData(new ImageData(adjusted, size.width, size.height), 0, 0)
    return canvas.toDataURL('image/jpeg', 0.92)
  } catch {
    return null
  }
}

/**
 * Aligns the present sides toward their common brightness/white balance.
 * Sides that already match are returned as the same string (no re-encode),
 * and fewer than two usable sides or any unavailable API leaves everything
 * untouched.
 */
export async function harmonizeSides(photos: SidePhotos): Promise<SidePhotos> {
  const keys = (Object.keys(photos) as SideKey[]).filter((key) => !!photos[key])
  if (keys.length < 2) return { ...photos }
  const loaded = new Map<SideKey, LoadedSide>()
  await Promise.all(
    keys.map(async (key) => {
      const side = await loadSide(photos[key])
      if (side) loaded.set(key, side)
    }),
  )
  const validKeys = keys.filter((key) => {
    const side = loaded.get(key)
    return !!side && side.stats.luma > 0
  })
  if (validKeys.length < 2) return { ...photos }
  const stats = validKeys.map((key) => (loaded.get(key) as LoadedSide).stats)
  const target = buildTarget(stats)
  if (!target) return { ...photos }
  const result: SidePhotos = { ...photos }
  for (let i = 0; i < validKeys.length; i++) {
    const key = validKeys[i]
    const gain = gainFor(stats[i], target)
    if (gain.identity) continue
    const encoded = await encodeSide(loaded.get(key) as LoadedSide, gain)
    if (encoded) result[key] = encoded
  }
  return result
}

/**
 * Aligns one side to the average of already-stored reference sides (used when
 * replacing a single photo so the other stored images are not re-encoded).
 */
export async function matchSideTo(dataUrl: string, references: string[]): Promise<string> {
  if (!dataUrl) return dataUrl
  const refs = references.filter((value) => !!value)
  if (!refs.length) return dataUrl
  const [side, ...loadedRefs] = await Promise.all([
    loadSide(dataUrl),
    ...refs.map((ref) => loadSide(ref)),
  ])
  if (!side || side.stats.luma <= 0) return dataUrl
  const refStats = loadedRefs
    .filter((ref): ref is LoadedSide => !!ref && ref.stats.luma > 0)
    .map((ref) => ref.stats)
  const target = buildTarget(refStats)
  if (!target) return dataUrl
  const gain = gainFor(side.stats, target)
  if (gain.identity) return dataUrl
  return (await encodeSide(side, gain)) || dataUrl
}
