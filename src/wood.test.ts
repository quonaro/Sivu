import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SHELF_WOOD,
  isCustomShelfWood,
  normalizeCustomWood,
  normalizeShelfWood,
  resolveShelfWood,
  SHELF_WOODS,
  shelfWoodStyle,
} from './wood'

describe('shelf wood finishes', () => {
  it('exposes distinct finishes with a complete set of plank variables', () => {
    expect(SHELF_WOODS).toHaveLength(6)
    expect(new Set(SHELF_WOODS.map((wood) => wood.id)).size).toBe(6)
    for (const wood of SHELF_WOODS) {
      for (const value of Object.values(wood.vars)) expect(value.trim()).not.toBe('')
      expect(shelfWoodStyle(wood.id)).toEqual(wood.vars)
    }
  })

  it('falls back to oak for missing or unknown finishes', () => {
    expect(DEFAULT_SHELF_WOOD).toBe('oak')
    expect(resolveShelfWood().id).toBe('oak')
    expect(resolveShelfWood('unknown').id).toBe('oak')
    expect(normalizeShelfWood('walnut')).toBe('walnut')
    expect(normalizeShelfWood('bogus')).toBe('oak')
    expect(normalizeShelfWood(undefined)).toBe('oak')
  })

  it('accepts any hex color and derives a full plank palette from it', () => {
    expect(normalizeCustomWood('#3B82F6')).toBe('#3b82f6')
    expect(normalizeCustomWood('#abc')).toBe('#aabbcc')
    expect(normalizeCustomWood('#12')).toBeNull()
    expect(normalizeCustomWood('red')).toBeNull()
    expect(normalizeShelfWood('#3B82F6')).toBe('#3b82f6')
    expect(normalizeShelfWood('#12')).toBe('oak')
    expect(isCustomShelfWood('#3b82f6')).toBe(true)
    expect(isCustomShelfWood('oak')).toBe(false)

    const option = resolveShelfWood('#3b82f6')
    expect(option.id).toBe('#3b82f6')
    expect(option.vars['--plank-wood-mid']).toBe('#3b82f6')
    expect(option.vars['--plank-wood-light']).not.toBe('#3b82f6')
    expect(option.vars['--plank-wood-edge']).not.toBe('#3b82f6')
    for (const value of Object.values(option.vars)) expect(value.trim()).not.toBe('')
    expect(shelfWoodStyle('#3b82f6')).toEqual(option.vars)
  })
})
