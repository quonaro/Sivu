<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import SegmentedControl from '../components/SegmentedControl.vue'
import ThemeSettings from '../components/ThemeSettings.vue'
import { QUALITY_LEVELS, type Quality } from '../quality'
import type { SegmentedOption } from '../segmented'
import {
  exportData,
  fillDemoLibrary,
  importData,
  resetData,
  setCoverQuality,
  setDetectModel,
  setLang,
  setRenderQuality,
  store,
  toast,
} from '../store'
import type { DetectModel } from '../types'
import {
  appVersion,
  checkForUpdate,
  downloadUpdate,
  grantInstallPermission,
  perms,
  permsRelevant,
  refreshPermissions,
  update,
} from '../update'

const { t } = useI18n()
const detectModels: DetectModel[] = ['quality', 'balanced', 'speed', 'sivu']
const qualityLevels = QUALITY_LEVELS
const languageOptions: SegmentedOption<'ru' | 'en'>[] = [
  { value: 'ru', label: 'Русский' },
  { value: 'en', label: 'English' },
]
const detectModelOptions = computed<SegmentedOption<DetectModel>[]>(() =>
  detectModels.map((value) => ({ value, label: t(`profile.models.${value}`) })),
)
const qualityOptions = computed<SegmentedOption<Quality>[]>(() =>
  qualityLevels.map((value) => ({ value, label: t(`profile.quality.${value}`) })),
)
const fileInput = ref<HTMLInputElement | null>(null)
const confirmReset = ref(false)
const isDev = import.meta.env.DEV

function download(): void {
  const blob = new Blob([exportData()], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `bookshelf-${new Date().toISOString().slice(0, 10)}.json`
  link.click()
  URL.revokeObjectURL(url)
}

async function onImport(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  const ok = await importData(await file.text())
  toast(ok ? t('profile.imported') : t('profile.importFailed'))
  input.value = ''
}

async function onReset(): Promise<void> {
  if (!confirmReset.value) {
    confirmReset.value = true
    return
  }
  await resetData()
  confirmReset.value = false
  toast(t('profile.resetDone'))
}

async function onFillDemo(): Promise<void> {
  await fillDemoLibrary()
  toast(t('profile.demoFilled'))
}

onMounted(() => {
  void refreshPermissions()
})

const checkedAtLabel = computed(() => {
  const ts = update.checkedAt
  if (!ts) return ''
  return new Intl.DateTimeFormat(store.settings.lang === 'ru' ? 'ru-RU' : 'en-US', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ts))
})

const updateLabel = computed(() => {
  if (update.status === 'checking') return t('profile.updateChecking')
  if (update.status === 'available') {
    return t('profile.updateAvailable', { version: update.latest })
  }
  if (update.status === 'uptodate') {
    return checkedAtLabel.value
      ? t('profile.updateCheckedAt', { date: checkedAtLabel.value })
      : t('profile.updateUpToDate')
  }
  if (update.status === 'error') return t('profile.updateError')
  return checkedAtLabel.value
    ? t('profile.updateCheckedAt', { date: checkedAtLabel.value })
    : t('profile.checkUpdates')
})
</script>

<template>
  <div class="view profile">
    <h1 class="view__title">{{ t('profile.title') }}</h1>

    <section class="section">
      <h2>{{ t('profile.appearance') }}</h2>
      <ThemeSettings />
    </section>

    <section class="section">
      <h2>{{ t('profile.language') }}</h2>
      <SegmentedControl
        :model-value="store.settings.lang"
        :options="languageOptions"
        :aria-label="t('profile.language')"
        @change="setLang"
      />
    </section>

    <section class="section">
      <h2>{{ t('profile.detectModel') }}</h2>
      <p class="section__hint">{{ t('profile.detectModelHint') }}</p>
      <SegmentedControl
        :model-value="store.settings.detectModel"
        :options="detectModelOptions"
        :aria-label="t('profile.detectModel')"
        @change="setDetectModel"
      />
    </section>

    <section class="section">
      <h2>{{ t('profile.renderQuality') }}</h2>
      <p class="section__hint">{{ t('profile.renderQualityHint') }}</p>
      <SegmentedControl
        :model-value="store.settings.renderQuality"
        :options="qualityOptions"
        :aria-label="t('profile.renderQuality')"
        @change="setRenderQuality"
      />
    </section>

    <section class="section">
      <h2>{{ t('profile.coverQuality') }}</h2>
      <p class="section__hint">{{ t('profile.coverQualityHint') }}</p>
      <SegmentedControl
        :model-value="store.settings.coverQuality"
        :options="qualityOptions"
        :aria-label="t('profile.coverQuality')"
        @change="setCoverQuality"
      />
    </section>

    <section v-if="isDev" class="section profile__dev">
      <h2>{{ t('profile.dev') }}</h2>
      <p class="section__hint">{{ t('profile.devHint') }}</p>
      <button type="button" class="btn btn--ghost" @click="onFillDemo">
        {{ t('profile.fillDemo') }}
      </button>
    </section>

    <section class="section">
      <h2>{{ t('profile.backup') }}</h2>
      <p class="section__hint">{{ t('profile.backupHint') }}</p>
      <div class="profile__actions">
        <button type="button" class="btn" @click="download">{{ t('profile.export') }}</button>
        <button type="button" class="btn btn--ghost" @click="fileInput?.click()">
          {{ t('profile.import') }}
        </button>
        <input ref="fileInput" type="file" accept="application/json" hidden @change="onImport" />
      </div>
    </section>

    <section class="section profile__updates">
      <h2>{{ t('profile.updates') }}</h2>
      <div class="update-card">
        <div class="update-card__row">
          <div>
            <div class="update-card__version">
              {{ t('profile.version', { version: appVersion }) }}
            </div>
            <div class="update-card__status">{{ updateLabel }}</div>
          </div>
          <button
            v-if="update.status !== 'available'"
            type="button"
            class="btn btn--ghost update-card__check"
            :disabled="update.busy"
            @click="checkForUpdate"
          >
            {{ t('profile.checkUpdates') }}
          </button>
        </div>
        <div v-if="update.status === 'available'" class="update-card__available">
          <div v-if="update.dl === 'downloading'" class="update-card__progress">
            <div class="update-progress">
              <div class="update-progress__fill" :style="{ width: `${update.progress}%` }"></div>
            </div>
            <p class="update-card__hint">
              {{ t('profile.downloading', { percent: update.progress }) }}
            </p>
          </div>
          <button v-else type="button" class="btn btn--wide" @click="downloadUpdate">
            {{ update.dl === 'ready' ? t('profile.installAgain') : t('profile.downloadInstall') }}
          </button>
          <p v-if="update.dl === 'error'" class="update-card__error">
            {{ t('profile.downloadError') }}
          </p>
        </div>
        <div v-if="permsRelevant() && perms.install === 'denied'" class="update-card__permission">
          <span>{{ t('profile.installPermission') }}</span>
          <button
            type="button"
            class="btn btn--ghost update-card__small"
            @click="grantInstallPermission"
          >
            {{ t('profile.openInstallSettings') }}
          </button>
        </div>
      </div>
    </section>

    <section class="section">
      <h2>{{ t('profile.danger') }}</h2>
      <button type="button" class="btn btn--danger" @click="onReset">
        {{ confirmReset ? t('profile.resetConfirm') : t('profile.reset') }}
      </button>
    </section>

    <footer class="profile__about">
      <p>Sivu {{ appVersion }}</p>
    </footer>
  </div>
</template>
