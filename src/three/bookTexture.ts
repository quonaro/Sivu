import { bookFaceRatios } from '../bookSize'
import { coverPalette } from '../coverPalette'
import { paintCoverMaterial, resolveCoverTexture } from '../material'
import { spinePalette, type SpinePalette } from '../shelf'
import type { BookSize, CoverTexture, PageColor } from '../types'

// Default physical book proportions used by the 3D preview mesh.
export const BOOK_W = 0.66
export const BOOK_H = 1
export const BOOK_D = 0.18

export type CoverSide = 'front' | 'back'
export type Face = CoverSide | 'spine'

export interface BookArt {
  spine?: string
  cover?: string
  coverBack?: string
  title?: string
  author?: string
  size?: BookSize
  coverTexture?: CoverTexture
  pageColor?: PageColor
}

export function faceAspect(face: Face, size?: Partial<BookSize> | null): number {
  const ratios = bookFaceRatios(size)
  return face === 'spine' ? ratios.spine : ratios.cover
}

export function faceSize(
  face: Face,
  height: number,
  size?: Partial<BookSize> | null,
): { width: number; height: number } {
  return { width: Math.max(1, Math.round(height * faceAspect(face, size))), height }
}

/** Source rect for object-fit: cover, centered. */
export function coverRect(
  imageWidth: number,
  imageHeight: number,
  targetWidth: number,
  targetHeight: number,
): { sx: number; sy: number; sw: number; sh: number } {
  if (!imageWidth || !imageHeight) return { sx: 0, sy: 0, sw: 0, sh: 0 }
  const scale = Math.max(targetWidth / imageWidth, targetHeight / imageHeight)
  const sw = Math.min(imageWidth, targetWidth / scale)
  const sh = Math.min(imageHeight, targetHeight / scale)
  return {
    sx: (imageWidth - sw) / 2,
    sy: (imageHeight - sh) / 2,
    sw,
    sh,
  }
}

const imageCache = new Map<string, Promise<HTMLImageElement | null>>()

export function loadImage(src: string): Promise<HTMLImageElement | null> {
  const cached = imageCache.get(src)
  if (cached) return cached
  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(null)
      return
    }
    const img = new Image()
    if (/^https?:\/\//i.test(src)) img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img.naturalWidth ? img : null)
    img.onerror = () => {
      imageCache.delete(src)
      resolve(null)
    }
    img.src = src
  })
  imageCache.set(src, promise)
  return promise
}

function canvas2d(
  width: number,
  height: number,
): {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D | null
} {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return { canvas, ctx: canvas.getContext('2d') }
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const test = line ? `${line} ${word}` : word
    if (line && ctx.measureText(test).width > maxWidth) {
      lines.push(line)
      line = word
      if (lines.length === maxLines) break
    } else {
      line = test
    }
  }
  if (line && lines.length < maxLines) lines.push(line)
  return lines
}

function drawPlaceholder(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  face: Face,
  title = '',
  author = '',
  palette: SpinePalette = spinePalette(`${title || 'Книга'}|${author}`),
  coverTexture: CoverTexture = 'paper',
): void {
  const gradient = ctx.createLinearGradient(0, 0, w, h)
  gradient.addColorStop(0, face === 'back' ? palette.to : palette.from)
  gradient.addColorStop(1, face === 'back' ? palette.from : palette.to)
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, w, h)

  if (face === 'spine') {
    ctx.fillStyle = palette.accent
    ctx.globalAlpha = 0.75
    ctx.fillRect(0, h * 0.08, w, Math.max(2, h * 0.012))
    ctx.fillRect(0, h * 0.9, w, Math.max(2, h * 0.012))
    ctx.globalAlpha = 1
    paintCoverMaterial(ctx, w, h, coverTexture)
    return
  }

  ctx.strokeStyle = palette.accent
  ctx.globalAlpha = 0.65
  ctx.lineWidth = Math.max(2, w * 0.012)
  const inset = w * 0.075
  ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2)
  ctx.globalAlpha = 1

  if (title) {
    const titleSize = Math.max(14, Math.round(h * (face === 'back' ? 0.05 : 0.072)))
    ctx.fillStyle = palette.ink
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `600 ${titleSize}px Georgia, "Times New Roman", serif`
    const lines = wrapLines(ctx, title, w * 0.76, face === 'back' ? 2 : 4)
    const lineHeight = titleSize * 1.22
    const blockHeight = lines.length * lineHeight
    let y = face === 'back' ? h * 0.78 - blockHeight / 2 : h * 0.44 - blockHeight / 2
    for (const line of lines) {
      ctx.fillText(line, w / 2, y + lineHeight / 2)
      y += lineHeight
    }
    if (author) {
      const authorSize = Math.max(10, Math.round(h * 0.038))
      ctx.font = `400 ${authorSize}px system-ui, sans-serif`
      ctx.globalAlpha = 0.85
      ctx.fillText(author, w / 2, y + authorSize * 0.9)
      ctx.globalAlpha = 1
    }
  }
  paintCoverMaterial(ctx, w, h, coverTexture)
}

function paintFace(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  face: Face,
  art: BookArt,
  img: HTMLImageElement | null,
  palette?: SpinePalette,
): void {
  const title = art.title ?? ''
  const author = art.author ?? ''
  if (!img) {
    drawPlaceholder(ctx, w, h, face, title, author, palette, resolveCoverTexture(art.coverTexture))
    return
  }
  try {
    const rect = coverRect(img.naturalWidth || img.width, img.naturalHeight || img.height, w, h)
    ctx.drawImage(img, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, w, h)
    // A cross-origin image without CORS headers taints the canvas; detect it
    // now and fall back to the painted placeholder instead of failing in WebGL.
    ctx.getImageData(0, 0, 1, 1)
  } catch {
    ctx.clearRect(0, 0, w, h)
    drawPlaceholder(ctx, w, h, face, title, author, palette, resolveCoverTexture(art.coverTexture))
    return
  }
  paintCoverMaterial(ctx, w, h, resolveCoverTexture(art.coverTexture))
}

export async function buildFaceCanvas(
  face: Face,
  art: BookArt,
  height: number,
): Promise<HTMLCanvasElement> {
  const { width, height: h } = faceSize(face, height, art.size)
  const { canvas, ctx } = canvas2d(width, h)
  if (!ctx) return canvas
  const src = face === 'front' ? art.cover : face === 'back' ? art.coverBack : art.spine
  const img = src ? await loadImage(src) : null
  const palette = !img && art.cover ? ((await coverPalette(art.cover)) ?? undefined) : undefined
  paintFace(ctx, width, h, face, art, img, palette)
  return canvas
}
