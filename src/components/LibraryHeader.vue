<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { fitShelfTitleSize, SHELF_TITLE_FONT_MAX } from '../shelf'
import type { SegmentedOption } from '../segmented'
import { store } from '../store'
import type { Cabinet } from '../types'
import AppIcon from './AppIcon.vue'
import SegmentedControl from './SegmentedControl.vue'

const props = defineProps<{
  wide: boolean
  cabinets: Cabinet[]
  columns: number
  groupIndex: number
  activeCabinet?: Cabinet
  cabinetBookCount: number
  searchOpen: boolean
}>()
const emit = defineEmits<{
  'update:groupIndex': [index: number]
  openPicker: []
  openSearch: []
  closeSearch: []
  scan: []
}>()

const { t, locale } = useI18n()

const searchInput = ref<HTMLInputElement | null>(null)
const shelfNameEl = ref<HTMLButtonElement | null>(null)
const shelfLabelEl = ref<HTMLSpanElement | null>(null)
const shelfTitleSize = ref(SHELF_TITLE_FONT_MAX)
let titleResizeObserver: ResizeObserver | null = null

/** Wide screens pick a group of cabinets instead of a single active cabinet. */
const groupTabs = computed<SegmentedOption<number>[]>(() => {
  if (!props.wide) return []
  const columns = Math.max(1, props.columns)
  const tabs: SegmentedOption<number>[] = []
  for (let start = 0; start < props.cabinets.length; start += columns) {
    const from = start + 1
    const to = Math.min(props.cabinets.length, start + columns)
    const label = from === to ? props.cabinets[start].name : t('library.groupRange', { from, to })
    tabs.push({ value: tabs.length, label })
  }
  return tabs
})

/** Shrink the shelf title font size so a long name fits on one line. */
function fitShelfTitle() {
  const button = shelfNameEl.value
  const label = shelfLabelEl.value
  const titles = button?.parentElement
  if (!button || !label || !titles) return
  const available = titles.clientWidth
  if (available <= 0) return
  const icon = button.querySelector<HTMLElement>('.icon')
  const gap = Number.parseFloat(getComputedStyle(button).gap) || 4
  const chrome = (icon?.offsetWidth || 18) + gap
  const previous = button.style.fontSize
  button.style.fontSize = `${SHELF_TITLE_FONT_MAX}px`
  const needed = label.scrollWidth
  button.style.fontSize = previous
  shelfTitleSize.value = fitShelfTitleSize(available - chrome, needed)
}

function observeTitles() {
  titleResizeObserver?.disconnect()
  titleResizeObserver = null
  const titles = shelfNameEl.value?.parentElement
  if (titles && typeof ResizeObserver !== 'undefined') {
    titleResizeObserver = new ResizeObserver(() => fitShelfTitle())
    titleResizeObserver.observe(titles)
  }
  fitShelfTitle()
}

onMounted(observeTitles)
onBeforeUnmount(() => {
  titleResizeObserver?.disconnect()
  titleResizeObserver = null
})

watch([() => props.activeCabinet?.name, locale, () => props.wide], async () => {
  await nextTick()
  observeTitles()
})

watch(
  () => props.searchOpen,
  async (open) => {
    if (!open) return
    await nextTick()
    searchInput.value?.focus()
  },
)
</script>

<template>
  <header class="library__head" :class="{ 'library__head--searching': searchOpen }">
    <div v-if="!wide" class="library__titles">
      <button
        ref="shelfNameEl"
        type="button"
        class="library__shelf-name"
        :style="{ fontSize: `${shelfTitleSize}px` }"
        @click="emit('openPicker')"
      >
        <span ref="shelfLabelEl" class="library__shelf-label">
          {{ activeCabinet?.name ?? t('shelf.fallback') }}
        </span>
        <AppIcon name="chevron-down" />
      </button>
      <p class="library__count">{{ t('shelf.books', cabinetBookCount) }}</p>
    </div>
    <div v-else class="library__groups">
      <SegmentedControl
        class="library__group-tabs"
        role="tablist"
        :model-value="groupIndex"
        :options="groupTabs"
        @change="(index) => emit('update:groupIndex', index)"
      />
    </div>
    <div class="library__actions">
      <button
        v-if="!searchOpen"
        type="button"
        class="round-btn"
        :aria-label="t('library.searchPlaceholder')"
        @click="emit('openSearch')"
      >
        <AppIcon name="search" />
      </button>
      <Transition name="search-morph">
        <div v-if="searchOpen" class="library__search">
          <AppIcon name="search" class="library__search-icon" />
          <input
            ref="searchInput"
            v-model="store.query"
            type="search"
            :placeholder="t('library.searchPlaceholder')"
            @keydown.esc="emit('closeSearch')"
          />
          <button type="button" class="icon-btn" @click="emit('closeSearch')">
            <AppIcon name="close" />
          </button>
        </div>
      </Transition>
      <button type="button" class="round-btn round-btn--accent" @click="emit('scan')">
        <AppIcon name="scan" />
      </button>
    </div>
  </header>
</template>
