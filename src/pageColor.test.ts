import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PAGE_COLOR,
  isCustomPageColor,
  normalizeCustomPageColor,
  PAGE_TONES,
  pageCssVars,
  pageTone,
  paintPageBlock,
  resolvePageColor,
} from './pageColor'
import { PAGE_COLORS } from './types'

function stubCtx() {
  const fills: Array<{ style: string; rect: number[] }> = []
  const lines: Array<{ style: string; from: number[]; to: number[] }> = []
  let move: number[] = []
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
    fillRect: (...rect: number[]) => {
      fills.push({ style: String(ctx.fillStyle), rect })
    },
    beginPath: () => {},
    moveTo: (...from: number[]) => {
      move = from
    },
    lineTo: (...to: number[]) => {
      lines.push({ style: String(ctx.strokeStyle), from: move, to })
    },
    stroke: () => {},
  } as unknown as CanvasRenderingContext2D
  return { ctx, fills, lines }
}

describe('resolvePageColor', () => {
  it('accepts every page color and falls back to cream for anything else', () => {
    for (const color of PAGE_COLORS) expect(resolvePageColor(color)).toBe(color)
    expect(resolvePageColor(undefined)).toBe('cream')
    expect(DEFAULT_PAGE_COLOR).toBe('cream')
    expect(resolvePageColor('leather')).toBe('cream')
  })

  it('gives every page color a distinct base tone and canvas fill', () => {
    const tones = PAGE_COLORS.map((color) => pageTone(color))
    expect(new Set(tones.map((tone) => tone.base)).size).toBe(PAGE_COLORS.length)
    expect(new Set(tones.map((tone) => tone.fill)).size).toBe(PAGE_COLORS.length)
    expect(pageTone('unknown')).toEqual(PAGE_TONES.cream)
  })

  it('accepts custom hex colors, normalizes them and derives a full tone', () => {
    expect(resolvePageColor('#3B82F6')).toBe('#3b82f6')
    expect(resolvePageColor('#abc')).toBe('#aabbcc')
    expect(resolvePageColor('#12')).toBe('cream')
    expect(normalizeCustomPageColor('nope')).toBeNull()
    expect(isCustomPageColor('#3b82f6')).toBe(true)
    expect(isCustomPageColor('cream')).toBe(false)
    expect(pageTone('#3b82f6').base).toBe('#3b82f6')
    expect(pageTone('#3b82f6').fill).toBe('#3b82f6')
    // Dark custom tints get light sheet lines; light tints get dark ones.
    expect(pageTone('#111111').line).toBe('rgb(69 69 69 / 8%)')
    expect(pageTone('#111111').stroke).toBe('#454545')
    expect(pageTone('#f0f0f0').line).toBe('rgb(187 187 187 / 15%)')
  })
})

describe('pageCssVars', () => {
  it('maps a page color to the shelf, thumbnail and swatch variables', () => {
    const vars = pageCssVars('aged')
    expect(vars).toMatchObject({
      '--page-edge': '#b99c60',
      '--page-light': '#eedcb0',
      '--page-mid': '#dbc48d',
      '--page-dark': '#e6d1a1',
      '--page-face-light': '#f2e1b8',
      '--page-face-mid': '#e0c98f',
      '--page-face-dark': '#c9ab6b',
    })
  })

  it('uses cream variables for missing or invalid colors', () => {
    expect(pageCssVars(undefined)).toEqual(pageCssVars('cream'))
    expect(pageCssVars('rainbow')).toEqual(pageCssVars('cream'))
  })
})

describe('paintPageBlock', () => {
  it('fills the canvas with the tone and rules lines in its stroke color', () => {
    const tone = pageTone('black')
    const { ctx, fills, lines } = stubCtx()
    paintPageBlock(ctx, 64, 64, tone)
    expect(fills).toHaveLength(1)
    expect(fills[0]).toEqual({ style: tone.fill, rect: [0, 0, 64, 64] })
    expect(lines.length).toBe(16)
    expect(lines.every((line) => line.style === tone.stroke)).toBe(true)
    expect(lines[0]?.from).toEqual([0, 3])
    expect(lines[0]?.to).toEqual([64, 3])
    expect(lines.at(-1)?.to).toEqual([64, 63])
  })
})
