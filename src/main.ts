import { createApp, nextTick } from 'vue'
import App from './App.vue'
import { wallpaperSource } from './art'
import { dismissBootSplash, waitForBootReady } from './boot'
import { disableContextMenu } from './contextMenu'
import { i18n } from './i18n'
import { activeCabinet, initStore, store } from './store'
import { applyCachedTheme, applyThemeToDom, effectiveTheme } from './theme'
import { checkForUpdate, requestStartupPermissions } from './update'
import './style.css'

disableContextMenu()

async function start() {
  // Cached theme first (index.html already did this pre-paint) so the async
  // storage wait below can't flash the fallback palette.
  applyCachedTheme()
  try {
    await initStore()
  } catch (error) {
    console.error('bookshelf: could not initialize local storage', error)
  }
  i18n.global.locale.value = store.settings.lang
  const applyTheme = (): void => {
    applyThemeToDom(
      effectiveTheme(store.settings),
      store.settings.accent,
      store.settings.preset,
      store.settings.themeMode,
    )
  }
  applyTheme()
  if (typeof window.matchMedia === 'function') {
    window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
      if (store.settings.themeMode === 'system') applyTheme()
    })
  }
  createApp(App).use(i18n).mount('#app')
  // Keep the pre-paint splash up while the shelf's book photos decode and the
  // cover edge strips bake, then let it fade into the ready library.
  try {
    await nextTick()
    await waitForBootReady({
      root: document,
      wallpaper: wallpaperSource(activeCabinet.value?.wallpaper),
    })
    await nextTick()
  } finally {
    dismissBootSplash()
  }
  // Non-blocking follow-ups: permission prompts and the auto-update check.
  void requestStartupPermissions()
  void checkForUpdate()
}

void start()
