import type { ShelfWood } from './types'

/** CSS custom properties painted onto the 3D plank faces and wood swatches. */
export interface ShelfWoodVars {
  '--plank-wood-edge': string
  '--plank-wood-mid': string
  '--plank-wood-light': string
  '--plank-end-light': string
  '--plank-end-mid': string
  '--plank-end-dark': string
  '--plank-grain': string
  '--plank-grain-soft': string
}

export interface ShelfWoodOption {
  id: ShelfWood
  vars: ShelfWoodVars
}

export const SHELF_WOODS: ShelfWoodOption[] = [
  {
    id: 'oak',
    vars: {
      '--plank-wood-edge': '#c6985f',
      '--plank-wood-mid': '#dcb37b',
      '--plank-wood-light': '#e5c18d',
      '--plank-end-light': '#d2a46c',
      '--plank-end-mid': '#b98650',
      '--plank-end-dark': '#996b3a',
      '--plank-grain': 'rgb(104 62 26 / 17%)',
      '--plank-grain-soft': 'rgb(100 60 25 / 8%)',
    },
  },
  {
    id: 'walnut',
    vars: {
      '--plank-wood-edge': '#5d3d28',
      '--plank-wood-mid': '#7c5237',
      '--plank-wood-light': '#9c6b47',
      '--plank-end-light': '#8d6247',
      '--plank-end-mid': '#6d4831',
      '--plank-end-dark': '#4a2f1f',
      '--plank-grain': 'rgb(50 26 12 / 26%)',
      '--plank-grain-soft': 'rgb(50 28 14 / 12%)',
    },
  },
  {
    id: 'cherry',
    vars: {
      '--plank-wood-edge': '#8e4830',
      '--plank-wood-mid': '#b15f41',
      '--plank-wood-light': '#cf7d59',
      '--plank-end-light': '#bd6d4e',
      '--plank-end-mid': '#9a4f38',
      '--plank-end-dark': '#713424',
      '--plank-grain': 'rgb(82 30 16 / 22%)',
      '--plank-grain-soft': 'rgb(90 36 20 / 11%)',
    },
  },
  {
    id: 'birch',
    vars: {
      '--plank-wood-edge': '#cdb188',
      '--plank-wood-mid': '#e3cda6',
      '--plank-wood-light': '#f2e4c8',
      '--plank-end-light': '#ebd9b9',
      '--plank-end-mid': '#d3bb95',
      '--plank-end-dark': '#b39870',
      '--plank-grain': 'rgb(112 84 48 / 15%)',
      '--plank-grain-soft': 'rgb(112 84 48 / 7%)',
    },
  },
  {
    id: 'ash',
    vars: {
      '--plank-wood-edge': '#a99b86',
      '--plank-wood-mid': '#c4b8a5',
      '--plank-wood-light': '#dcd3c4',
      '--plank-end-light': '#d0c6b6',
      '--plank-end-mid': '#b5a995',
      '--plank-end-dark': '#93856f',
      '--plank-grain': 'rgb(82 72 56 / 18%)',
      '--plank-grain-soft': 'rgb(82 72 56 / 8%)',
    },
  },
  {
    id: 'ebony',
    vars: {
      '--plank-wood-edge': '#2f241d',
      '--plank-wood-mid': '#4a382c',
      '--plank-wood-light': '#66503e',
      '--plank-end-light': '#5a4637',
      '--plank-end-mid': '#403026',
      '--plank-end-dark': '#271c15',
      '--plank-grain': 'rgb(15 8 4 / 30%)',
      '--plank-grain-soft': 'rgb(20 12 8 / 14%)',
    },
  },
]

export const DEFAULT_SHELF_WOOD: ShelfWood = 'oak'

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

function customWoodVars(rgb: Rgb): ShelfWoodVars {
  const grain = mix(rgb, BLACK, 0.55)
  return {
    '--plank-wood-edge': formatHex(mix(rgb, BLACK, 0.2)),
    '--plank-wood-mid': formatHex(rgb),
    '--plank-wood-light': formatHex(mix(rgb, WHITE, 0.2)),
    '--plank-end-light': formatHex(mix(rgb, WHITE, 0.08)),
    '--plank-end-mid': formatHex(mix(rgb, BLACK, 0.1)),
    '--plank-end-dark': formatHex(mix(rgb, BLACK, 0.26)),
    '--plank-grain': cssRgb(grain, 22),
    '--plank-grain-soft': cssRgb(grain, 10),
  }
}

/** Normalize `#rgb` / `#rrggbb` to lowercase `#rrggbb`, or null when invalid. */
export function normalizeCustomWood(value: unknown): `#${string}` | null {
  const rgb = parseHexColor(value)
  return rgb ? formatHex(rgb) : null
}

export function isCustomShelfWood(id: unknown): id is `#${string}` {
  return normalizeCustomWood(id) !== null
}

export function resolveShelfWood(id?: string): ShelfWoodOption {
  const preset = SHELF_WOODS.find((wood) => wood.id === id)
  if (preset) return preset
  const custom = normalizeCustomWood(id)
  if (custom) {
    const rgb = parseHexColor(custom)
    if (rgb) return { id: custom, vars: customWoodVars(rgb) }
  }
  return SHELF_WOODS[0]
}

/** Coerce a stored/passed value to a preset or custom color, falling back to oak. */
export function normalizeShelfWood(id: unknown): ShelfWood {
  const preset = SHELF_WOODS.find((wood) => wood.id === id)
  if (preset) return preset.id
  return normalizeCustomWood(id) ?? DEFAULT_SHELF_WOOD
}

export function shelfWoodStyle(id?: string): Record<string, string> {
  return { ...resolveShelfWood(id).vars }
}
