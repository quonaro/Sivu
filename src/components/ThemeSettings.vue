<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  ACCENTS,
  THEME_PRESETS,
  appliedThemeMode,
  applyThemeToDom,
  effectiveTheme,
  presetValue,
  type AccentMeta,
  type PresetVar,
  type ThemePreset,
} from '../theme'
import { runThemeWipe } from '../themeWipe'
import { setAccent, setPreset, setThemeMode, store } from '../store'
import type { SegmentedOption } from '../segmented'
import type { AccentKey, PresetKey, ThemeMode } from '../types'
import AppIcon from './AppIcon.vue'
import SegmentedControl from './SegmentedControl.vue'

const { t } = useI18n()

const accentEntries = Object.entries(ACCENTS) as [AccentKey, AccentMeta][]
const presetEntries = Object.entries(THEME_PRESETS) as [PresetKey, ThemePreset][]

const THEME_OPTIONS: { value: ThemeMode; labelKey: string; icon: 'moon' | 'monitor' | 'sun' }[] = [
  { value: 'dark', labelKey: 'profile.themeModes.dark', icon: 'moon' },
  { value: 'system', labelKey: 'profile.themeModes.system', icon: 'monitor' },
  { value: 'light', labelKey: 'profile.themeModes.light', icon: 'sun' },
]
const themeOptions = computed<SegmentedOption<ThemeMode>[]>(() =>
  THEME_OPTIONS.map((option) => ({
    value: option.value,
    label: t(option.labelKey),
    icon: option.icon,
  })),
)

function presetVar(key: PresetKey, name: PresetVar): string {
  // Preview follows the theme actually on screen — during a wipe it still
  // shows the old mode until apply() runs under full cover.
  return presetValue(key, appliedThemeMode.value, name)
}

// Pending choice: the wipe commits the settings only once the fill fully
// covers the screen, so the selection border doesn't wait on the old theme.
const pendingPreset = ref<PresetKey | null>(null)
const pendingAccent = ref<AccentKey | null>(null)
const pendingThemeMode = ref<ThemeMode | null>(null)
const shownPreset = computed(() => pendingPreset.value ?? store.settings.preset)
const shownAccent = computed(() => pendingAccent.value ?? store.settings.accent)
const shownThemeMode = computed(() => pendingThemeMode.value ?? store.settings.themeMode)

function applyAppearance(): void {
  applyThemeToDom(
    effectiveTheme(store.settings),
    store.settings.accent,
    store.settings.preset,
    store.settings.themeMode,
  )
}

async function setTheme(v: ThemeMode, e: MouseEvent): Promise<void> {
  pendingThemeMode.value = v
  // Theme mode switches wipe with plain black/white; presets & accent keep the accent color.
  const fill = effectiveTheme({ themeMode: v }) === 'light' ? '#ffffff' : '#000000'
  try {
    await runThemeWipe(
      e,
      async () => {
        await setThemeMode(v)
        pendingThemeMode.value = null
        applyAppearance()
      },
      fill,
    )
  } finally {
    pendingThemeMode.value = null
  }
}

async function setPresetChoice(v: PresetKey, e: MouseEvent): Promise<void> {
  const accent = THEME_PRESETS[v].accent
  pendingPreset.value = v
  try {
    await runThemeWipe(
      e,
      async () => {
        await setPreset(v)
        await setAccent(accent)
        pendingPreset.value = null
        applyAppearance()
      },
      ACCENTS[accent].value,
    )
  } finally {
    pendingPreset.value = null
  }
}

async function setAccentChoice(v: AccentKey, e: MouseEvent): Promise<void> {
  pendingAccent.value = v
  try {
    await runThemeWipe(
      e,
      async () => {
        await setAccent(v)
        pendingAccent.value = null
        applyAppearance()
      },
      ACCENTS[v].value,
    )
  } finally {
    pendingAccent.value = null
  }
}
</script>

<template>
  <div class="theme-settings">
    <div class="theme-field">
      <div class="theme-field__label">{{ t('profile.themeMode') }}</div>
      <SegmentedControl
        :model-value="shownThemeMode"
        :options="themeOptions"
        role="radiogroup"
        :aria-label="t('profile.themeMode')"
        @change="setTheme"
      />
    </div>

    <div class="theme-field">
      <div class="theme-field__label">{{ t('profile.colorTheme') }}</div>
      <div class="theme-presets" role="group" :aria-label="t('profile.colorTheme')">
        <button
          v-for="[key, preset] in presetEntries"
          :key="key"
          type="button"
          class="theme-preset"
          :class="{ 'theme-preset--active': shownPreset === key }"
          :aria-label="t(`profile.presets.${key}`)"
          :aria-pressed="shownPreset === key"
          @click="setPresetChoice(key, $event)"
        >
          <span class="theme-preset__preview" aria-hidden="true">
            <span :style="{ backgroundColor: presetVar(key, '--color-app-bg') }" />
            <span :style="{ backgroundColor: presetVar(key, '--color-app-card') }" />
          </span>
          <span class="theme-preset__meta">
            <span
              class="theme-preset__dot"
              :style="{ backgroundColor: ACCENTS[preset.accent].value }"
            />
            <span class="theme-preset__name">{{ t(`profile.presets.${key}`) }}</span>
          </span>
        </button>
      </div>
    </div>

    <div class="theme-field">
      <div class="theme-field__label">{{ t('profile.accentColor') }}</div>
      <div class="theme-accents" role="group" :aria-label="t('profile.accentColor')">
        <button
          v-for="[key, meta] in accentEntries"
          :key="key"
          type="button"
          class="theme-accent"
          :class="{ 'theme-accent--active': shownAccent === key }"
          :style="{ backgroundColor: meta.value, color: meta.fg ?? '#ffffff' }"
          :aria-label="t(`profile.accents.${key}`)"
          :title="t(`profile.accents.${key}`)"
          :aria-pressed="shownAccent === key"
          @click="setAccentChoice(key, $event)"
        >
          <AppIcon v-if="shownAccent === key" name="check" />
        </button>
      </div>
    </div>
  </div>
</template>
