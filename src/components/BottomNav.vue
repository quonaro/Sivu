<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { store } from '../store'
import { update } from '../update'
import AppIcon from './AppIcon.vue'

const { t } = useI18n()

const tabs = [
  { view: 'library', icon: 'library', label: 'nav.library' },
  { view: 'stats', icon: 'stats', label: 'nav.stats' },
  { view: 'profile', icon: 'user', label: 'nav.profile' },
] as const

const activeIndex = computed(() =>
  Math.max(
    0,
    tabs.findIndex((tab) => tab.view === store.view),
  ),
)

// The hump lives in one tab-wide slot and slides by whole slot widths; the
// active badge blooms inside the active tab. Both are driven from these vars.
const navStyle = computed(() => ({
  '--active-index': String(activeIndex.value),
  '--tabs': String(tabs.length),
}))

// A newer release only shows up inside Profile, so the Profile tab carries a
// dot (same as Vihko/SubsTrack) to make it discoverable.
const updateAvailable = () => update.status === 'available'

const labelFor = (view: string, key: string): string =>
  view === 'profile' && updateAvailable() ? t('nav.profileUpdate') : t(key)
</script>

<template>
  <nav class="tabbar" :style="navStyle">
    <div class="tabbar__hump" aria-hidden="true">
      <svg viewBox="0 0 144 38" preserveAspectRatio="none">
        <path d="M0 38V16C28 16 52 0 72 0s44 16 72 16v22Z" />
      </svg>
    </div>
    <button
      v-for="tab in tabs"
      :key="tab.view"
      type="button"
      class="tabbar__item"
      :class="{ 'tabbar__item--active': store.view === tab.view }"
      :aria-label="labelFor(tab.view, tab.label)"
      :aria-current="store.view === tab.view ? 'page' : undefined"
      @click="store.view = tab.view"
    >
      <span class="tabbar__badge" aria-hidden="true"></span>
      <span class="tabbar__icon">
        <AppIcon :name="tab.icon" />
        <span
          v-if="tab.view === 'profile' && updateAvailable()"
          class="tabbar__update-dot"
          data-testid="update-dot"
          aria-hidden="true"
        ></span>
      </span>
    </button>
  </nav>
</template>
