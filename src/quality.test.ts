import { describe, expect, it } from 'vitest'
import {
  QUALITY_LEVELS,
  RENDER_TIERS,
  TEXTURE_HEIGHT,
  parseQuality,
  textureHeight,
} from './quality'

describe('quality tiers', () => {
  it('accepts the four Vihko levels and falls back to medium', () => {
    expect(QUALITY_LEVELS).toEqual(['low', 'medium', 'high', 'ultra'])
    for (const q of QUALITY_LEVELS) expect(parseQuality(q)).toBe(q)
    expect(parseQuality('nonsense')).toBe('medium')
    expect(parseQuality(undefined)).toBe('medium')
    expect(parseQuality('unknown', 'low')).toBe('low')
  })

  it('raises render budgets with the tier', () => {
    expect(RENDER_TIERS.low.composer).toBe(false)
    expect(RENDER_TIERS.medium.composer).toBe(false)
    expect(RENDER_TIERS.high.composer).toBe(true)
    expect(RENDER_TIERS.ultra.composer).toBe(true)
    expect(RENDER_TIERS.low.maxPixelRatio).toBeLessThanOrEqual(RENDER_TIERS.medium.maxPixelRatio)
    expect(RENDER_TIERS.medium.maxPixelRatio).toBeLessThanOrEqual(RENDER_TIERS.ultra.maxPixelRatio)
    expect(RENDER_TIERS.low.shadowSize).toBeLessThan(RENDER_TIERS.medium.shadowSize)
    expect(RENDER_TIERS.medium.shadowSize).toBeLessThan(RENDER_TIERS.high.shadowSize)
  })

  it('raises texture resolution with the tier', () => {
    expect(TEXTURE_HEIGHT.low).toBeLessThan(TEXTURE_HEIGHT.medium)
    expect(TEXTURE_HEIGHT.medium).toBeLessThan(TEXTURE_HEIGHT.high)
    expect(TEXTURE_HEIGHT.high).toBeLessThan(TEXTURE_HEIGHT.ultra)
    expect(textureHeight('ultra')).toBe(TEXTURE_HEIGHT.ultra)
    expect(textureHeight('missing' as never)).toBe(TEXTURE_HEIGHT.medium)
  })
})
