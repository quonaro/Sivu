import { Capacitor, registerPlugin, SystemBars, SystemBarsStyle } from '@capacitor/core'
import { ref } from 'vue'
import type { AccentKey, PresetKey, ThemeMode } from './types'

interface ThemeBarsPlugin {
  setTheme(options: {
    background: string
    dark: boolean
    navigationDark?: boolean
    persist?: boolean
  }): Promise<void>
}

/** Android-only native bridge (ThemeBarsPlugin.java): system bars + window chrome. */
const ThemeBars = registerPlugin<ThemeBarsPlugin>('ThemeBars')

export interface AccentMeta {
  label: string
  value: string
  /** Foreground for text/icons on the accent fill — amber needs a dark one. */
  fg?: string
}

export const ACCENTS: Record<AccentKey, AccentMeta> = {
  burgundy: { label: 'Бордовый', value: '#9b2335' },
  orange: { label: 'Оранжевый', value: '#f15a24' },
  violet: { label: 'Фиолетовый', value: '#8b5cf6' },
  blue: { label: 'Синий', value: '#3b82f6' },
  emerald: { label: 'Изумрудный', value: '#10b981' },
  pink: { label: 'Розовый', value: '#ec4899' },
  amber: { label: 'Янтарный', value: '#f59e0b', fg: '#1a1d24' },
  cyan: { label: 'Бирюзовый', value: '#06b6d4' },
}

export const DEFAULT_THEME_MODE: ThemeMode = 'light'
export const DEFAULT_ACCENT: AccentKey = 'burgundy'
export const DEFAULT_PRESET: PresetKey = 'warm'

const PRESET_VARS = [
  '--color-app-bg',
  '--color-app-bg2',
  '--color-app-card',
  '--color-app-border',
  '--color-app-text',
  '--color-app-text-muted',
] as const

export type PresetVar = (typeof PRESET_VARS)[number]

export interface ThemePreset {
  label: string
  /** Accent selected automatically when the preset is picked. Still overridable. */
  accent: AccentKey
  light: Partial<Record<PresetVar, string>>
  dark: Partial<Record<PresetVar, string>>
}

export const THEME_PRESETS: Record<PresetKey, ThemePreset> = {
  warm: {
    label: 'Стандартная',
    accent: 'burgundy',
    light: {
      '--color-app-bg': '#fdfaf4',
      '--color-app-bg2': '#fffefa',
      '--color-app-card': '#f7f3ea',
      '--color-app-border': '#e9e1d2',
      '--color-app-text': '#332819',
      '--color-app-text-muted': '#786753',
    },
    dark: {
      '--color-app-bg': '#1d1a16',
      '--color-app-bg2': '#221f1b',
      '--color-app-card': '#28241f',
      '--color-app-border': '#332f28',
      '--color-app-text': '#f1ede5',
      '--color-app-text-muted': '#b2a599',
    },
  },
  default: { label: 'Графит', accent: 'violet', light: {}, dark: {} },
  nord: {
    label: 'Nord',
    accent: 'cyan',
    light: {
      '--color-app-bg': '#f8fafb',
      '--color-app-bg2': '#f6f7f9',
      '--color-app-card': '#f4f4f6',
      '--color-app-border': '#e8ecf2',
      '--color-app-text': '#242932',
      '--color-app-text-muted': '#485265',
    },
    dark: {
      '--color-app-bg': '#1c1f26',
      '--color-app-bg2': '#22262f',
      '--color-app-card': '#292e38',
      '--color-app-border': '#373e4e',
      '--color-app-text': '#f5f7f9',
      '--color-app-text-muted': '#a6b2c9',
    },
  },
  solarized: {
    label: 'Solarized',
    accent: 'blue',
    light: {
      '--color-app-bg': '#fdf6e3',
      '--color-app-bg2': '#f6f1e4',
      '--color-app-card': '#efede6',
      '--color-app-border': '#eae1c8',
      '--color-app-text': '#46575d',
      '--color-app-text-muted': '#657a81',
    },
    dark: {
      '--color-app-bg': '#002b36',
      '--color-app-bg2': '#04303c',
      '--color-app-card': '#073541',
      '--color-app-border': '#123e49',
      '--color-app-text': '#abb9ba',
      '--color-app-text-muted': '#9dadaf',
    },
  },
  contrast: {
    label: 'Контрастная',
    accent: 'blue',
    light: {
      '--color-app-bg': '#ffffff',
      '--color-app-bg2': '#fbfbfb',
      '--color-app-card': '#f7f7f7',
      '--color-app-border': '#ebebeb',
      '--color-app-text': '#000000',
      '--color-app-text-muted': '#404040',
    },
    dark: {
      '--color-app-bg': '#000000',
      '--color-app-bg2': '#0a0a0a',
      '--color-app-card': '#141414',
      '--color-app-border': '#242424',
      '--color-app-text': '#ffffff',
      '--color-app-text-muted': '#cccccc',
    },
  },
}

/** Base palette for the `default` preset (no per-preset overrides). */
export const PRESET_FALLBACK: Record<'dark' | 'light', Record<PresetVar, string>> = {
  dark: {
    '--color-app-bg': '#0f1115',
    '--color-app-bg2': '#171a21',
    '--color-app-card': '#1e222b',
    '--color-app-border': '#2a2f3a',
    '--color-app-text': '#e8eaf0',
    '--color-app-text-muted': '#8a8f9e',
  },
  light: {
    '--color-app-bg': '#f5f6f8',
    '--color-app-bg2': '#ffffff',
    '--color-app-card': '#ffffff',
    '--color-app-border': '#e2e4ea',
    '--color-app-text': '#1a1d24',
    '--color-app-text-muted': '#6b7080',
  },
}

export function parseThemeMode(value: unknown): ThemeMode {
  return value === 'dark' || value === 'light' || value === 'system' ? value : DEFAULT_THEME_MODE
}

export function parseAccent(value: unknown): AccentKey {
  return typeof value === 'string' && value in ACCENTS ? (value as AccentKey) : DEFAULT_ACCENT
}

export function parsePreset(value: unknown): PresetKey {
  return typeof value === 'string' && value in THEME_PRESETS ? (value as PresetKey) : DEFAULT_PRESET
}

/** Theme mode actually applied to the DOM — lags store.settings during a theme wipe. */
export const appliedThemeMode = ref<'dark' | 'light'>('light')

/**
 * Last applied theme, mirrored into localStorage so the inline boot script in
 * index.html can paint it before the bundle (and the async DB read) runs —
 * otherwise the CSS defaults flash for a frame on a light/dark mismatch.
 */
export const THEME_CACHE_KEY = 'bookshelf:theme'

export interface ThemeCache {
  themeMode: ThemeMode
  /** Ready-made inline declarations per mode, applied verbatim by the boot script. */
  css: Record<'dark' | 'light', string>
  /** `theme-color` / page background per mode. */
  bg: Record<'dark' | 'light', string>
}

const DARK_BG = PRESET_FALLBACK.dark['--color-app-bg']
const LIGHT_BG = PRESET_FALLBACK.light['--color-app-bg']
let appliedBackground = LIGHT_BG

/** Last page background handed to the theme chrome (CSS `--color-app-bg`). */
export function themeBackground(): string {
  return appliedBackground
}

export function systemThemeMode(): 'dark' | 'light' {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'dark'
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

export function effectiveTheme(settings: { themeMode: ThemeMode }): 'dark' | 'light' {
  if (settings.themeMode === 'system') return systemThemeMode()
  return settings.themeMode === 'light' ? 'light' : 'dark'
}

export function resolveThemeMode(themeMode: ThemeMode | undefined): 'dark' | 'light' {
  if (themeMode === 'system' || !themeMode) return systemThemeMode()
  return themeMode === 'light' ? 'light' : 'dark'
}

function presetOverrides(preset: PresetKey, theme: 'dark' | 'light') {
  return (THEME_PRESETS[preset] ?? THEME_PRESETS.default)[theme] ?? {}
}

/** Resolved surface color for a preset/mode, including the default fallback. */
export function presetValue(preset: PresetKey, mode: 'dark' | 'light', name: PresetVar): string {
  return presetOverrides(preset, mode)[name] ?? PRESET_FALLBACK[mode][name]
}

function presetBg(preset: PresetKey, theme: 'dark' | 'light'): string {
  return (
    presetOverrides(preset, theme)['--color-app-bg'] ?? (theme === 'light' ? LIGHT_BG : DARK_BG)
  )
}

function themeDeclarations(theme: 'dark' | 'light', accent: AccentKey, preset: PresetKey): string {
  const meta = ACCENTS[accent] ?? ACCENTS[DEFAULT_ACCENT]
  const entries: [string, string][] = [
    ['--color-accent', meta.value],
    ['--color-accent-fg', meta.fg ?? '#ffffff'],
  ]
  const overrides = presetOverrides(preset, theme)
  for (const name of PRESET_VARS) {
    const value = overrides[name]
    if (value) entries.push([name, value])
  }
  return entries.map(([name, value]) => `${name}:${value}`).join(';')
}

function setThemeColorMeta(value: string): void {
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', value)
}

/** Background of the full-screen photo crop editor. */
export const CROP_EDITOR_BG = '#14100d'

/**
 * System bars sit over the edge-to-edge WebView; their icon contrast and native
 * window background must follow the applied theme/preset. Android goes through
 * the custom ThemeBars plugin (which also persists the choice for the next
 * cold start); other native platforms only need the bar icon style.
 */
export function syncSystemBars(
  theme: 'dark' | 'light',
  background = appliedBackground,
  persist = true,
  navigationDark = theme === 'dark',
): void {
  if (!Capacitor.isNativePlatform()) return
  const dark = theme === 'dark'
  if (Capacitor.getPlatform() === 'android') {
    void ThemeBars.setTheme({ background, dark, navigationDark, persist }).catch(() => undefined)
    return
  }
  void SystemBars.setStyle({
    style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light,
  }).catch(() => undefined)
}

/** Dark chrome for full-screen dark editors (photo crop) over any app theme. */
export function syncCropBars(): void {
  syncSystemBars('dark', CROP_EDITOR_BG, false, true)
}

/**
 * System bars for the scanner flow: its top edge is always dark (#14100d),
 * while the light search/confirm surfaces keep a light navigation bar.
 */
export function syncScanBars(navigationDark = true): void {
  syncSystemBars('dark', CROP_EDITOR_BG, false, navigationDark)
}

/** Re-apply the active app theme's bars after a dark overlay closes. */
export function restoreThemeBars(): void {
  syncSystemBars(appliedThemeMode.value, themeBackground())
}

function writeThemeCache(themeMode: ThemeMode, accent: AccentKey, preset: PresetKey): void {
  const cache: ThemeCache = {
    themeMode,
    css: {
      dark: themeDeclarations('dark', accent, preset),
      light: themeDeclarations('light', accent, preset),
    },
    bg: { dark: presetBg(preset, 'dark'), light: presetBg(preset, 'light') },
  }
  try {
    localStorage.setItem(THEME_CACHE_KEY, JSON.stringify(cache))
  } catch {
    // Private mode / quota — the boot script just falls back to the CSS defaults.
  }
}

function themeDeclarationNames(): string[] {
  return ['--color-accent', '--color-accent-fg', ...PRESET_VARS]
}

/**
 * Applies cached inline declarations one property at a time. Never assign
 * `style.cssText`: on Android the native shell injects `--safe-area-inset-*`
 * inline on the same root element, and replacing cssText would wipe them
 * (the WebView then paints content under the status bar).
 */
function applyThemeDeclarations(css: string): void {
  const root = document.documentElement
  for (const name of themeDeclarationNames()) root.style.removeProperty(name)
  for (const part of css.split(';')) {
    const separator = part.indexOf(':')
    if (separator <= 0) continue
    const name = part.slice(0, separator).trim()
    const value = part.slice(separator + 1).trim()
    if (name && value) root.style.setProperty(name, value)
  }
}

/**
 * Synchronously paints the cached theme (also done inline in index.html before
 * the first paint). Returns false when nothing was cached yet.
 */
export function applyCachedTheme(): boolean {
  let cache: ThemeCache | null = null
  try {
    cache = JSON.parse(localStorage.getItem(THEME_CACHE_KEY) ?? 'null') as ThemeCache | null
  } catch {
    cache = null
  }
  if (!cache?.css) return false
  const mode = resolveThemeMode(cache.themeMode)
  const root = document.documentElement
  root.classList.toggle('light', mode === 'light')
  applyThemeDeclarations(cache.css[mode] ?? '')
  const bg = cache.bg?.[mode] ?? (mode === 'light' ? LIGHT_BG : DARK_BG)
  // Literal background covers the gap before style.css loads; the runtime
  // applyThemeToDom() drops it so the CSS variables own the color again.
  root.style.backgroundColor = bg
  setThemeColorMeta(bg)
  appliedThemeMode.value = mode
  appliedBackground = bg
  return true
}

export function applyThemeToDom(
  theme: 'dark' | 'light',
  accent: AccentKey,
  preset: PresetKey,
  themeMode: ThemeMode = theme,
): void {
  const root = document.documentElement
  root.classList.toggle('light', theme === 'light')
  appliedThemeMode.value = theme
  const meta = ACCENTS[accent] ?? ACCENTS[DEFAULT_ACCENT]
  root.style.setProperty('--color-accent', meta.value)
  root.style.setProperty('--color-accent-fg', meta.fg ?? '#ffffff')
  const overrides = presetOverrides(preset, theme)
  for (const name of PRESET_VARS) {
    const value = overrides[name]
    if (value) root.style.setProperty(name, value)
    else root.style.removeProperty(name)
  }
  root.style.removeProperty('background-color')
  const bg = presetBg(preset, theme)
  appliedBackground = bg
  setThemeColorMeta(bg)
  syncSystemBars(theme, bg)
  writeThemeCache(themeMode, accent, preset)
}
