import { PAGE_COLORS, type PageColor, type PageColorPreset } from './types'

/**
 * Page-block tones shared by the shelf, thumbnails and the WebGL preview.
 * Cream reproduces the original paper look; older rows omit the field and
 * anything invalid falls back to it. Custom `#rrggbb` colors derive the same
 * set of gradient stops from one base tint.
 */
export const DEFAULT_PAGE_COLOR: PageColorPreset = 'cream'

export interface PageTone {
  /** Representative base color for pickers and UI swatches. */
  base: string
  /** Shelf top-block gradient stops (left → right). */
  edge: string
  light: string
  mid: string
  dark: string
  /** Thin ruled sheet edges over the shelf page block. */
  line: string
  /** Bottom shading over the shelf page block. */
  shade: string
  /** Face-out thumbnail page edges (side and top faces). */
  faceLight: string
  faceMid: string
  faceDark: string
  /** WebGL page-block canvas fill and ruled lines. */
  fill: string
  stroke: string
  /** Cardboard cover-board edge in the 3D preview. */
  board: string
}

export const PAGE_TONES: Record<PageColorPreset, PageTone> = {
  white: {
    base: '#f7f4ec',
    edge: '#d9d4c8',
    light: '#faf8f2',
    mid: '#efebe1',
    dark: '#f4f1e8',
    line: 'rgb(126 118 104 / 14%)',
    shade: 'rgb(84 78 64 / 20%)',
    faceLight: '#fdfcf8',
    faceMid: '#f2efe6',
    faceDark: '#e2ddd2',
    fill: '#f7f4ec',
    stroke: '#dcd7ca',
    board: '#e8e4da',
  },
  cream: {
    base: '#efe5cf',
    edge: '#cbbd9f',
    light: '#ecdfc8',
    mid: '#dccdae',
    dark: '#e5d7ba',
    line: 'rgb(110 84 48 / 13%)',
    shade: 'rgb(74 52 25 / 22%)',
    faceLight: '#f8f1e2',
    faceMid: '#e4d7bc',
    faceDark: '#d8cbb0',
    fill: '#efe5cf',
    stroke: '#d8cbb0',
    board: '#ded3bf',
  },
  aged: {
    base: '#e4cd97',
    edge: '#b99c60',
    light: '#eedcb0',
    mid: '#dbc48d',
    dark: '#e6d1a1',
    line: 'rgb(122 88 34 / 16%)',
    shade: 'rgb(92 60 16 / 24%)',
    faceLight: '#f2e1b8',
    faceMid: '#e0c98f',
    faceDark: '#c9ab6b',
    fill: '#e4cd97',
    stroke: '#c3a66a',
    board: '#d4bc84',
  },
  gray: {
    base: '#d7d4cc',
    edge: '#aeaa9f',
    light: '#e4e1da',
    mid: '#cac6bc',
    dark: '#d9d6ce',
    line: 'rgb(100 96 88 / 15%)',
    shade: 'rgb(60 56 48 / 20%)',
    faceLight: '#ece9e2',
    faceMid: '#d2cec4',
    faceDark: '#bdb8ac',
    fill: '#d7d4cc',
    stroke: '#b7b2a7',
    board: '#c8c4ba',
  },
  black: {
    base: '#2e2c29',
    edge: '#1c1a18',
    light: '#4a4641',
    mid: '#302d2a',
    dark: '#3d3935',
    line: 'rgb(255 255 255 / 8%)',
    shade: 'rgb(0 0 0 / 35%)',
    faceLight: '#4c4842',
    faceMid: '#33302c',
    faceDark: '#201e1c',
    fill: '#2e2c29',
    stroke: '#4a4641',
    board: '#262422',
  },
}

type Rgb = [number, number, number]

const WHITE: Rgb = [255, 255, 255]
const BLACK: Rgb = [0, 0, 0]

function parseHexColor(value: unknown): Rgb | null {
  if (typeof value !== 'string') return null
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim())
  if (!match) return null
  let hex = match[1].toLowerCase()
  if (hex.length === 3) {
    hex = hex
      .split('')
      .map((char) => char + char)
      .join('')
  }
  return [
    parseInt(hex.slice(0, 2), 16),
    parseInt(hex.slice(2, 4), 16),
    parseInt(hex.slice(4, 6), 16),
  ]
}

function formatHex([r, g, b]: Rgb): `#${string}` {
  return `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
}

function mix(from: Rgb, to: Rgb, amount: number): Rgb {
  return [
    Math.round(from[0] + (to[0] - from[0]) * amount),
    Math.round(from[1] + (to[1] - from[1]) * amount),
    Math.round(from[2] + (to[2] - from[2]) * amount),
  ]
}

function cssRgb([r, g, b]: Rgb, alpha: number): string {
  return `rgb(${r} ${g} ${b} / ${alpha}%)`
}

function isDark(rgb: Rgb): boolean {
  return (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000 < 96
}

function customPageTone(rgb: Rgb): PageTone {
  const dark = isDark(rgb)
  const line = dark ? mix(rgb, WHITE, 0.22) : mix(rgb, BLACK, 0.22)
  return {
    base: formatHex(rgb),
    edge: formatHex(mix(rgb, BLACK, 0.22)),
    light: formatHex(mix(rgb, WHITE, 0.18)),
    mid: formatHex(rgb),
    dark: formatHex(mix(rgb, WHITE, 0.05)),
    line: cssRgb(line, dark ? 8 : 15),
    shade: cssRgb(BLACK, dark ? 34 : 22),
    faceLight: formatHex(mix(rgb, WHITE, 0.24)),
    faceMid: formatHex(rgb),
    faceDark: formatHex(mix(rgb, BLACK, 0.16)),
    fill: formatHex(rgb),
    stroke: formatHex(line),
    board: formatHex(mix(rgb, BLACK, 0.12)),
  }
}

/** Normalize `#rgb` / `#rrggbb` to lowercase `#rrggbb`, or null when invalid. */
export function normalizeCustomPageColor(value: unknown): `#${string}` | null {
  const rgb = parseHexColor(value)
  return rgb ? formatHex(rgb) : null
}

export function isCustomPageColor(value: unknown): value is `#${string}` {
  return normalizeCustomPageColor(value) !== null
}

/** Coerce a stored/passed value to a preset or custom hex, falling back to cream. */
export function resolvePageColor(value: unknown): PageColor {
  const preset = PAGE_COLORS.find((color) => color === value)
  if (preset) return preset
  return normalizeCustomPageColor(value) ?? DEFAULT_PAGE_COLOR
}

export function pageTone(value: unknown): PageTone {
  const color = resolvePageColor(value)
  if (color in PAGE_TONES) return PAGE_TONES[color as PageColorPreset]
  const rgb = parseHexColor(color)
  return rgb ? customPageTone(rgb) : PAGE_TONES[DEFAULT_PAGE_COLOR as PageColorPreset]
}

/** CSS custom properties consumed by shelf, thumbnail and picker page blocks. */
export function pageCssVars(value: unknown): Record<string, string> {
  const tone = pageTone(value)
  return {
    '--page-edge': tone.edge,
    '--page-light': tone.light,
    '--page-mid': tone.mid,
    '--page-dark': tone.dark,
    '--page-line': tone.line,
    '--page-shade': tone.shade,
    '--page-face-light': tone.faceLight,
    '--page-face-mid': tone.faceMid,
    '--page-face-dark': tone.faceDark,
  }
}

/** Paint the ruled page-block canvas used as the 3D book's page texture. */
export function paintPageBlock(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tone: PageTone,
): void {
  ctx.fillStyle = tone.fill
  ctx.fillRect(0, 0, w, h)
  ctx.strokeStyle = tone.stroke
  ctx.lineWidth = 1
  for (let y = 3; y < h; y += 4) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(w, y)
    ctx.stroke()
  }
}
