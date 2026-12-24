/** User-facing graphics and cover texture quality tiers (same levels as Vihko). */
export const QUALITY_LEVELS = ['low', 'medium', 'high', 'ultra'] as const
export type Quality = (typeof QUALITY_LEVELS)[number]

export function parseQuality(value: unknown, fallback: Quality = 'medium'): Quality {
  return QUALITY_LEVELS.includes(value as Quality) ? (value as Quality) : fallback
}

export interface RenderTier {
  /** Pixel-ratio ceiling. */
  maxPixelRatio: number
  msaa: boolean
  composer: boolean
  shadowSize: number
  shadowRadius: number
  shadowBlur: number
}

/**
 * Render profiles per quality tier, mirroring Vihko's stage setup: low is the
 * battery saver, medium is the default with canvas MSAA, high/ultra turn on the
 * HDR composer + FXAA and a larger soft shadow map.
 */
export const RENDER_TIERS: Record<Quality, RenderTier> = {
  low: {
    maxPixelRatio: 1,
    msaa: false,
    composer: false,
    shadowSize: 512,
    shadowRadius: 3,
    shadowBlur: 4,
  },
  medium: {
    maxPixelRatio: 2,
    msaa: true,
    composer: false,
    shadowSize: 1024,
    shadowRadius: 3,
    shadowBlur: 4,
  },
  high: {
    maxPixelRatio: 2,
    msaa: false,
    composer: true,
    shadowSize: 2048,
    shadowRadius: 12,
    shadowBlur: 25,
  },
  ultra: {
    maxPixelRatio: 3,
    msaa: false,
    composer: true,
    shadowSize: 2048,
    shadowRadius: 16,
    shadowBlur: 32,
  },
}

/** Canvas height (px) for generated cover/spine textures per quality tier. */
export const TEXTURE_HEIGHT: Record<Quality, number> = {
  low: 512,
  medium: 768,
  high: 1024,
  ultra: 1536,
}

export function textureHeight(quality: Quality): number {
  return TEXTURE_HEIGHT[quality] ?? TEXTURE_HEIGHT.medium
}
