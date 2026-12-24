import type { BookSize } from './types'

/** Typical trade paperback: 132 × 200 mm, 36 mm thick. */
export const DEFAULT_BOOK_SIZE: BookSize = { width: 132, height: 200, thickness: 36 }

/** Approximate paper-block thickness per page (~80 g/m² offset) and cover boards. */
export const PAGE_THICKNESS_MM = 0.055
export const BINDING_THICKNESS_MM = 2

/** Physical reference height in millimetres that maps to 1 world unit in 3D. */
export const REFERENCE_BOOK_HEIGHT = 200
export const MIN_BOOK_SCALE = 0.65
export const MAX_BOOK_SCALE = 1.25

export const BOOK_SIZE_LIMITS = {
  width: { min: 60, max: 400 },
  height: { min: 80, max: 500 },
  thickness: { min: 2, max: 120 },
} as const

const LIMITS = BOOK_SIZE_LIMITS

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/** Validate and clamp a stored size; returns undefined for missing/invalid input. */
export function normalizeBookSize(size?: Partial<BookSize> | null): BookSize | undefined {
  if (!size) return undefined
  const { width, height, thickness } = size
  if (
    ![width, height, thickness].every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)
  )
    return undefined
  return {
    width: clamp(Math.round(width as number), LIMITS.width.min, LIMITS.width.max),
    height: clamp(Math.round(height as number), LIMITS.height.min, LIMITS.height.max),
    thickness: clamp(Math.round(thickness as number), LIMITS.thickness.min, LIMITS.thickness.max),
  }
}

/** Stored size or the default trade paperback, always valid and cloned. */
export function resolveBookSize(size?: Partial<BookSize> | null): BookSize {
  return normalizeBookSize(size) ?? { ...DEFAULT_BOOK_SIZE }
}

/**
 * Physical cover and spine aspect ratios shared by every renderer: the 2D
 * shelf, search thumbnails, the UV unwrap and the WebGL 3D preview. Keeping
 * one ratio source means a face photo is cropped and stretched the same way
 * everywhere; only the overall scale and camera perspective differ.
 */
export interface BookFaceRatios {
  /** Front/back cover width divided by height. */
  cover: number
  /** Spine thickness divided by height. */
  spine: number
}

export function bookFaceRatios(size?: Partial<BookSize> | null): BookFaceRatios {
  const resolved = resolveBookSize(size)
  return {
    cover: resolved.width / resolved.height,
    spine: resolved.thickness / resolved.height,
  }
}

/** Spine thickness derived from page count, clamped to valid book limits. */
export function thicknessFromPages(pages?: number): number | undefined {
  if (!pages || !Number.isFinite(pages) || pages <= 0) return undefined
  return clamp(
    Math.round(BINDING_THICKNESS_MM + pages * PAGE_THICKNESS_MM),
    LIMITS.thickness.min,
    LIMITS.thickness.max,
  )
}

/**
 * Size with width/height kept (or defaults) and thickness earned from the page
 * count. Without a valid page count the input size is returned unchanged.
 */
export function sizeWithThicknessFromPages(
  size: Partial<BookSize> | null | undefined,
  pages?: number,
): BookSize {
  const base = normalizeBookSize(size) ?? { ...DEFAULT_BOOK_SIZE }
  const thickness = thicknessFromPages(pages)
  return thickness === undefined ? base : { ...base, thickness }
}

/**
 * Book size inferred from a straightened spine photo: the photo's width to
 * height ratio is the real spine thickness on the default trim size, so the
 * 3D spine face and texture share one aspect instead of stretching the photo.
 */
export function bookSizeFromSpine(aspect: number): BookSize {
  const base = DEFAULT_BOOK_SIZE
  const safe = Number.isFinite(aspect) && aspect > 0 ? aspect : base.thickness / base.height
  const thickness = clamp(
    Math.round(base.height * safe),
    LIMITS.thickness.min,
    LIMITS.thickness.max,
  )
  return { width: base.width, height: base.height, thickness }
}

export interface BookDims {
  width: number
  height: number
  depth: number
}

/**
 * World-space mesh proportions: aspect ratios come from the physical size and
 * the absolute height is scaled relative to a standard book, clamped so very
 * small and very large volumes still fit the preview camera.
 */
export function bookDims(size?: Partial<BookSize> | null): BookDims {
  const resolved = resolveBookSize(size)
  const height = clamp(resolved.height / REFERENCE_BOOK_HEIGHT, MIN_BOOK_SCALE, MAX_BOOK_SCALE)
  return {
    width: (height * resolved.width) / resolved.height,
    height,
    depth: (height * resolved.thickness) / resolved.height,
  }
}
