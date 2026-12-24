/**
 * Crop math for user-supplied cabinet wallpapers. The crop frame has the same
 * 3:4 portrait ratio as the built-in wallpapers (1080 × 1440).
 */
export interface Size {
  width: number
  height: number
}

export interface CropState {
  /** Magnification over the minimum cover fit (1 = fill, 2 = 2× zoom). */
  zoom: number
  /** Horizontal image offset from the centered position, in frame pixels. */
  x: number
  /** Vertical image offset from the centered position, in frame pixels. */
  y: number
}

export const CROP_ASPECT = 3 / 4
export const MIN_ZOOM = 1
export const MAX_ZOOM = 3
export const WALLPAPER_OUTPUT_WIDTH = 1080
export const WALLPAPER_OUTPUT_HEIGHT = 1440

function coverScale(frame: Size, image: Size): number {
  return Math.max(frame.width / image.width, frame.height / image.height)
}

/** Keeps the zoom in range and the image edges outside the crop frame. */
export function clampCrop(state: CropState, frame: Size, image: Size): CropState {
  const zoom = Number.isFinite(state.zoom)
    ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, state.zoom))
    : MIN_ZOOM
  if (!(frame.width > 0 && frame.height > 0 && image.width > 0 && image.height > 0)) {
    return { zoom, x: 0, y: 0 }
  }
  const scale = coverScale(frame, image) * zoom
  const maxX = Math.max(0, (image.width * scale - frame.width) / 2)
  const maxY = Math.max(0, (image.height * scale - frame.height) / 2)
  const x = Number.isFinite(state.x) ? state.x : 0
  const y = Number.isFinite(state.y) ? state.y : 0
  return {
    zoom,
    x: Math.min(maxX, Math.max(-maxX, x)),
    y: Math.min(maxY, Math.max(-maxY, y)),
  }
}

/** Rendered image box inside the frame, used by the crop editor CSS. */
export function displayRect(
  state: CropState,
  frame: Size,
  image: Size,
): { width: number; height: number; left: number; top: number } {
  const crop = clampCrop(state, frame, image)
  const scale = coverScale(frame, image) * crop.zoom
  const width = image.width * scale
  const height = image.height * scale
  return {
    width,
    height,
    left: (frame.width - width) / 2 + crop.x,
    top: (frame.height - height) / 2 + crop.y,
  }
}

/** Source rectangle in image pixels that fills the frame. */
export function sourceRect(
  state: CropState,
  frame: Size,
  image: Size,
): { x: number; y: number; width: number; height: number } {
  const crop = clampCrop(state, frame, image)
  const scale = coverScale(frame, image) * crop.zoom
  const rect = displayRect(crop, frame, image)
  return {
    x: -rect.left / scale + 0,
    y: -rect.top / scale + 0,
    width: frame.width / scale,
    height: frame.height / scale,
  }
}

/** Renders the chosen crop as a compressed data URL for shelf.wallpaper. */
export function wallpaperDataUrl(
  image: CanvasImageSource,
  imageSize: Size,
  state: CropState,
  frame: Size,
  outputWidth = WALLPAPER_OUTPUT_WIDTH,
  outputHeight = WALLPAPER_OUTPUT_HEIGHT,
): string | null {
  const source = sourceRect(state, frame, imageSize)
  if (!(source.width > 0 && source.height > 0)) return null
  const canvas = document.createElement('canvas')
  canvas.width = outputWidth
  canvas.height = outputHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(
    image,
    source.x,
    source.y,
    source.width,
    source.height,
    0,
    0,
    outputWidth,
    outputHeight,
  )
  return canvas.toDataURL('image/jpeg', 0.84)
}
