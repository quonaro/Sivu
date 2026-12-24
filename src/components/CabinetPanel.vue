<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { wallpaperSource } from '../art'
import { shelfRowHeight } from '../shelf'
import { cabinetBooks } from '../store'
import type { Book, BookStatus, Cabinet, Shelf } from '../types'
import AppIcon from './AppIcon.vue'
import ShelfRow from './ShelfRow.vue'

const props = withDefaults(
  defineProps<{
    cabinet: Cabinet
    shelves: Shelf[]
    /** Wide grid mode renders the cabinet heading inside every panel. */
    showHeader: boolean
    active: boolean
    scale?: number
    draggingBook?: Book | null
    dropTarget?: { shelfId: string; index: number } | null
    dropGhost?: {
      shelfId: string
      book: Book
      left: number
      top: number
      dx: number
      dy: number
      ready: boolean
    } | null
    settlingBookId?: string | null
    landedBookId?: string | null
    statusFilter?: BookStatus | 'all'
  }>(),
  { scale: 1 },
)
const emit = defineEmits<{
  activate: []
  open: [book: Book]
  spineDown: [event: PointerEvent, book: Book]
  dropGhostEnd: []
  woodPress: [shelf: Shelf]
  edit: []
}>()

const { t } = useI18n()
const bookCount = computed(() => cabinetBooks(props.cabinet.id).length)
// The cabinet's rows share one height fitted to the tallest book it holds, so
// shelves stay dense without breaking the constant rhythm inside a cabinet.
// Include an incoming drag ghost when this cabinet is its drop target so the
// flying book never gets clipped by a shorter row while it lands.
const rowHeight = computed(() => {
  const books = [...cabinetBooks(props.cabinet.id)]
  const target = props.dropTarget
  if (props.draggingBook && target && props.shelves.some((shelf) => shelf.id === target.shelfId)) {
    books.push(props.draggingBook)
  }
  return shelfRowHeight(props.scale, books)
})
const wallpaper = computed(() => wallpaperSource(props.cabinet.wallpaper))
const panelStyle = computed(() =>
  wallpaper.value ? { '--cabinet-wallpaper': `url(${wallpaper.value})` } : undefined,
)

function onOpen(book: Book): void {
  emit('open', book)
}

function onSpineDown(event: PointerEvent, book: Book): void {
  emit('spineDown', event, book)
}

function onWoodPress(shelf: Shelf): void {
  emit('woodPress', shelf)
}
</script>

<template>
  <section
    class="cabinet"
    :class="{
      'cabinet--active': active,
      'cabinet--single': !showHeader,
      'cabinet--wallpaper': showHeader && !!wallpaper,
    }"
    :style="panelStyle"
    :data-cabinet="cabinet.id"
    @click="emit('activate')"
  >
    <header v-if="showHeader" class="cabinet__head">
      <h2 class="cabinet__name">{{ cabinet.name }}</h2>
      <p class="cabinet__count">{{ t('shelf.books', bookCount) }}</p>
      <button
        type="button"
        class="icon-btn cabinet__edit"
        :aria-label="t('library.cabinetSettings')"
        :title="t('library.cabinetSettings')"
        @click.stop="emit('edit')"
      >
        <AppIcon name="edit" />
      </button>
    </header>
    <TransitionGroup name="shelf-row" tag="div" class="library__shelf-list">
      <ShelfRow
        v-for="shelf in shelves"
        :key="shelf.id"
        :shelf="shelf"
        :active="active"
        :scale="scale"
        :row-height="rowHeight"
        :dragging-book="draggingBook"
        :drop-index="dropTarget?.shelfId === shelf.id ? dropTarget.index : null"
        :drop-ghost="dropGhost?.shelfId === shelf.id ? dropGhost : null"
        :settling-book-id="settlingBookId ?? null"
        :landed-book-id="landedBookId ?? null"
        :status-filter="statusFilter"
        @activate="emit('activate')"
        @open="onOpen"
        @spine-down="onSpineDown"
        @drop-ghost-end="emit('dropGhostEnd')"
        @wood-press="onWoodPress"
      />
    </TransitionGroup>
  </section>
</template>
