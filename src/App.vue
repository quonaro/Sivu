<script setup lang="ts">
import { computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import BookSheet from './components/BookSheet.vue'
import BottomNav from './components/BottomNav.vue'
import { wallpaperSource } from './art'
import { activeCabinet, store } from './store'
import { useShelfLayout } from './useShelfLayout'
import LibraryView from './views/LibraryView.vue'
import ProfileView from './views/ProfileView.vue'
import ScanView from './views/ScanView.vue'
import StatsView from './views/StatsView.vue'

const { locale } = useI18n()
const { wide } = useShelfLayout()

watch(
  () => store.settings.lang,
  (lang) => {
    locale.value = lang
  },
  { immediate: true },
)

const views = {
  library: LibraryView,
  scan: ScanView,
  stats: StatsView,
  profile: ProfileView,
}

const current = computed(() => views[store.view])

// The cabinet wallpaper lives on the app shell, outside the transitioned and
// scrolled view: a fixed pseudo-element inside `.library` became relative to
// the view while `.view-enter-active` carried a transform, so switching tabs
// rescaled/cropped the background for the duration of the transition.
// Wide library panels paint their own cabinet wallpapers inside the grid;
// the shell backdrop stays neutral there so panels stay clearly separated.
const wallpaper = computed(() =>
  store.view === 'library' && !wide.value
    ? wallpaperSource(activeCabinet.value?.wallpaper)
    : undefined,
)
const wallpaperLayer = computed(() => (wallpaper.value ? `url(${wallpaper.value})` : undefined))
const appStyle = computed(() =>
  wallpaperLayer.value ? { '--wallpaper-layer': wallpaperLayer.value } : undefined,
)
</script>

<template>
  <div class="app" :class="{ 'app--wallpaper': !!wallpaperLayer }" :style="appStyle">
    <Transition name="view" mode="out-in">
      <component :is="current" :key="store.view" />
    </Transition>
    <BottomNav v-if="store.view !== 'scan'" />
    <BookSheet />
    <Transition name="toast">
      <div v-if="store.toast" class="toast">{{ store.toast }}</div>
    </Transition>
  </div>
</template>
