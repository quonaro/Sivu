import { describe, expect, it } from 'vitest'
import {
  bookPickTarget,
  materialFinish,
  materialRoughness,
  SPINE_MATERIAL_SLOTS,
} from './bookScene'

describe('bookScene spine materials', () => {
  it('uses cover materials on the spine edges that sit beside the covers', () => {
    // BoxGeometry face order is +x, -x, +y, -y, +z, -z.
    expect(SPINE_MATERIAL_SLOTS[1]).toBe('spine')
    expect(SPINE_MATERIAL_SLOTS[4]).toBe('front')
    expect(SPINE_MATERIAL_SLOTS[5]).toBe('back')
  })

  it('never shows raw board on the front-facing or back-facing spine edges', () => {
    expect(SPINE_MATERIAL_SLOTS[4]).not.toBe('board')
    expect(SPINE_MATERIAL_SLOTS[5]).not.toBe('board')
  })
})

describe('bookScene material surfaces', () => {
  it('maps cover materials to distinct roughness values', () => {
    expect(materialRoughness('smooth')).toBeLessThan(materialRoughness('paper'))
    expect(materialRoughness('comic')).toBeGreaterThan(materialRoughness('paper'))
    expect(materialRoughness(undefined)).toBe(materialRoughness('paper'))
    expect(materialRoughness('unknown')).toBe(materialRoughness('paper'))
  })

  it('gives smooth covers a stronger gloss than paper and comic', () => {
    expect(materialFinish('smooth').envMapIntensity).toBeGreaterThan(
      materialFinish('paper').envMapIntensity,
    )
    expect(materialFinish('paper').envMapIntensity).toBeGreaterThan(
      materialFinish('comic').envMapIntensity,
    )
    expect(materialFinish('unknown')).toEqual(materialFinish('paper'))
  })
})

describe('bookScene tap targets', () => {
  const parts = { front: { name: 'front' }, back: { name: 'back' }, spine: { name: 'spine' } }

  it('maps front, back and spine hits to their photo parts', () => {
    expect(bookPickTarget(parts.front, parts)).toBe('front')
    expect(bookPickTarget(parts.back, parts)).toBe('back')
    expect(bookPickTarget(parts.spine, parts)).toBe('spine')
  })

  it('ignores taps that miss the book or hit another mesh', () => {
    expect(bookPickTarget(undefined, parts)).toBeNull()
    expect(bookPickTarget({ name: 'pages' }, parts)).toBeNull()
  })
})
