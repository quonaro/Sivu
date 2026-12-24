import type { CoverTexture } from './types'

/**
 * Cover materials copied from Vihko: paper is the default matte finish with
 * fine grain, smooth is a flat grain-free cover and comic prints halftone dots.
 * Older rows omit the field, so anything invalid falls back to paper.
 */
export const DEFAULT_COVER_TEXTURE: CoverTexture = 'paper'

export function resolveCoverTexture(value: unknown): CoverTexture {
  return value === 'paper' || value === 'smooth' || value === 'comic'
    ? value
    : DEFAULT_COVER_TEXTURE
}

// Texture sizes inside the 3D preview are baked at 512-1536 px while the CSS
// swatches render at ~280 px; scale the patterns from the face height so the
// three materials look the same on the shelf and in the WebGL book.
const CSS_REFERENCE_HEIGHT = 280

function paperGrain(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const scale = Math.max(1, h / CSS_REFERENCE_HEIGHT)
  const step = 3 * scale
  const line = Math.max(1, scale)
  const prevAlpha = ctx.globalAlpha
  ctx.globalAlpha = 0.55
  ctx.fillStyle = 'rgba(255,255,255,0.06)'
  for (let y = 0; y < h; y += step) ctx.fillRect(0, y, w, line)
  ctx.fillStyle = 'rgba(0,0,0,0.04)'
  for (let x = 0; x < w; x += step) ctx.fillRect(x, 0, line, h)
  ctx.globalAlpha = prevAlpha
}

function comicHalftone(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const scale = Math.max(1, h / CSS_REFERENCE_HEIGHT)
  const step = 7 * scale
  const radius = Math.max(0.9, 0.8 * scale)
  const prevAlpha = ctx.globalAlpha
  ctx.fillStyle = 'rgba(24,18,15,0.55)'
  ctx.globalAlpha = 0.45
  for (let y = step / 2; y < h; y += step) {
    for (let x = step / 2; x < w; x += step) {
      ctx.beginPath()
      ctx.arc(x, y, radius, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.globalAlpha = prevAlpha
}

/** Paint the selected cover material onto generated or photographed face art. */
export function paintCoverMaterial(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  texture: CoverTexture,
): void {
  if (texture === 'comic') {
    comicHalftone(ctx, w, h)
    return
  }
  if (texture === 'smooth') return
  paperGrain(ctx, w, h)
}
