import type { SpinePalette } from './shelf'

/**
 * Builds a spine palette from the cover art itself, so a book added without a
 * spine photo gets a generated spine that matches the cover instead of a
 * random title-hash color.
 */

const CACHE_LIMIT = 120

interface Bin {
  count: number
  r: number
  g: number
  b: number
}

interface Hsl {
  h: number
  s: number
  l: number
}

function rgbToHsl(r: number, g: number, b: number): Hsl {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return { h: 0, s: 0, l: l * 100 }
  const s = d / (1 - Math.abs(2 * l - 1))
  let h: number
  if (max === rn) h = ((gn - bn) / d) % 6
  else if (max === gn) h = (bn - rn) / d + 2
  else h = (rn - gn) / d + 4
  h *= 60
  if (h < 0) h += 360
  return { h, s: s * 100, l: l * 100 }
}

function hsl(h: number, s: number, l: number): string {
  return `hsl(${Math.round(h)} ${Math.round(s)}% ${Math.round(l)}%)`
}

/** Picks the dominant pixel color and a contrasting accent from RGBA pixels. */
export function paletteFromPixels(data: Uint8ClampedArray): SpinePalette | null {
  const bins = new Map<number, Bin>()
  let total = 0
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 128) continue
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
    const bin = bins.get(key)
    if (bin) {
      bin.count++
      bin.r += r
      bin.g += g
      bin.b += b
    } else {
      bins.set(key, { count: 1, r, g, b })
    }
    total++
  }
  if (!total) return null

  let dominant: Bin | null = null
  let accent: { bin: Bin; score: number } | null = null
  for (const bin of bins.values()) {
    if (!dominant || bin.count > dominant.count) dominant = bin
    const r = bin.r / bin.count
    const g = bin.g / bin.count
    const b = bin.b / bin.count
    const chroma = Math.max(r, g, b) - Math.min(r, g, b)
    const ratio = bin.count / total
    if (bin.count < 2 || ratio < 0.004 || chroma < 24) continue
    const score = chroma * Math.sqrt(ratio)
    if (!accent || score > accent.score) accent = { bin, score }
  }
  if (!dominant) return null

  const base = rgbToHsl(
    dominant.r / dominant.count,
    dominant.g / dominant.count,
    dominant.b / dominant.count,
  )
  const from = hsl(base.h, base.s, Math.min(94, Math.max(14, base.l + 4)))
  const to = hsl(base.h, base.s, Math.min(90, Math.max(10, base.l - 4)))
  const lightBase = base.l > 58
  let accentColor = lightBase
    ? hsl(base.h, Math.min(base.s + 10, 35), 16)
    : hsl(base.h, Math.min(base.s + 10, 35), 94)
  if (accent) {
    const c = accent.bin
    const ahsl = rgbToHsl(c.r / c.count, c.g / c.count, c.b / c.count)
    if (Math.abs(ahsl.l - base.l) >= 18) {
      accentColor = hsl(ahsl.h, Math.max(ahsl.s, 35), ahsl.l)
    }
  }
  const ink = lightBase
    ? hsl(base.h, Math.min(base.s + 10, 35), 16)
    : hsl(base.h, Math.min(base.s + 10, 35), 94)
  return { from, to, ink, accent: accentColor }
}

function paletteFromImage(img: HTMLImageElement): SpinePalette | null {
  try {
    const size = 24
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, size, size)
    return paletteFromPixels(ctx.getImageData(0, 0, size, size).data)
  } catch {
    return null
  }
}

async function extractCoverPalette(source: string): Promise<SpinePalette | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null
  try {
    const img = new Image()
    if (/^https?:\/\//i.test(source)) img.crossOrigin = 'anonymous'
    img.src = source
    // jsdom exposes an Image without decode(); real browsers don't.
    if (typeof img.decode !== 'function') return null
    await img.decode().catch(() => undefined)
    if (!img.naturalWidth || !img.naturalHeight) return null
    return paletteFromImage(img)
  } catch {
    return null
  }
}

const pending = new Map<string, Promise<SpinePalette | null>>()
const resolved = new Map<string, SpinePalette>()

/** Resolved cover palette, available synchronously for remounted shelf books. */
export function peekCoverPalette(source?: string): SpinePalette | null {
  return source ? (resolved.get(source) ?? null) : null
}

/** Shared, cached cover-derived palette. Resolves to null for unreadable art. */
export function coverPalette(source?: string): Promise<SpinePalette | null> {
  if (!source) return Promise.resolve(null)
  const cached = resolved.get(source)
  if (cached) return Promise.resolve(cached)
  const running = pending.get(source)
  if (running) return running
  const job = extractCoverPalette(source).then((palette) => {
    pending.delete(source)
    if (palette) {
      resolved.set(source, palette)
      while (resolved.size > CACHE_LIMIT) {
        const oldest = resolved.keys().next().value
        if (oldest === undefined) break
        resolved.delete(oldest)
      }
    }
    return palette
  })
  pending.set(source, job)
  return job
}
