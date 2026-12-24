<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import AddFab from '../components/AddFab.vue'
import BookContextMenu from '../components/BookContextMenu.vue'
import BookFace from '../components/BookFace.vue'
import BookQuotesModal from '../components/BookQuotesModal.vue'
import BookSpine from '../components/BookSpine.vue'
import CabinetPanel from '../components/CabinetPanel.vue'
import LibraryHeader from '../components/LibraryHeader.vue'
import PromptDialog from '../components/PromptDialog.vue'
import SegmentedControl from '../components/SegmentedControl.vue'
import ShelfPicker from '../components/ShelfPicker.vue'
import ShelfWoodPicker from '../components/ShelfWoodPicker.vue'
import { tapFeedback } from '../haptics'
import type { SegmentedOption } from '../segmented'
import { insertIndexAt } from '../shelf'
import { STATUS_ICONS } from '../status'
import {
  activeCabinet,
  addBook,
  addCabinet,
  addShelf,
  bookById,
  cabinetBooks,
  cabinetShelves,
  canPlaceBookOnShelf,
  moveBook,
  renameCabinet,
  removeCabinet,
  searchResults,
  shelfById,
  store,
  toast,
} from '../store'
import type { Book, BookStatus, Cabinet, Shelf } from '../types'
import { usePrompt } from '../usePrompt'
import { useShelfLayout } from '../useShelfLayout'
import { useShelfReflow } from '../useShelfReflow'

const { t } = useI18n()

const searchOpen = ref(false)
const pickerOpen = ref(false)
const woodShelfId = ref<string | null>(null)
const menuBookId = ref<string | null>(null)
const menuBook = computed(() => (menuBookId.value ? (bookById(menuBookId.value) ?? null) : null))
const quotesBookId = ref<string | null>(null)
const quotesBook = computed(() =>
  quotesBookId.value ? (bookById(quotesBookId.value) ?? null) : null,
)
const woodShelf = computed(() =>
  woodShelfId.value ? (shelfById(woodShelfId.value) ?? null) : null,
)
const cabinetBookCount = computed(() => cabinetBooks(store.activeCabinetId).length)
const { scale, columns, wide } = useShelfLayout()
const orderedCabinets = computed<Cabinet[]>(() =>
  [...store.cabinets].sort((a, b) => a.position - b.position),
)
/** Wide screens page cabinets in groups sized by how many columns fit. */
const groupIndex = computed(() => {
  if (!wide.value) return 0
  const cols = Math.max(1, columns.value)
  const index = orderedCabinets.value.findIndex((cabinet) => cabinet.id === store.activeCabinetId)
  return index < 0 ? 0 : Math.floor(index / cols)
})
const visibleCabinets = computed<Cabinet[]>(() => {
  if (!wide.value) return activeCabinet.value ? [activeCabinet.value] : []
  const cols = Math.max(1, columns.value)
  const start = groupIndex.value * cols
  return orderedCabinets.value.slice(start, start + cols)
})

function selectGroup(index: number) {
  const cols = Math.max(1, columns.value)
  const first = orderedCabinets.value[index * cols]
  if (first) store.activeCabinetId = first.id
}

function openCabinetSettings(cabinet: Cabinet) {
  store.activeCabinetId = cabinet.id
  pickerOpen.value = true
}

const statusFilter = ref<BookStatus | 'all'>('all')
const statusTabs = ['all', 'reading', 'want', 'finished'] as const
type StatusTab = (typeof statusTabs)[number]
const statusTabOptions = computed<SegmentedOption<StatusTab>[]>(() =>
  statusTabs.map((value) => ({
    value,
    label: value === 'all' ? t('library.all') : t(`status.${value}`),
    icon: value === 'all' ? 'library' : STATUS_ICONS[value],
  })),
)

const visibleBooks = computed(() => (store.query.trim() ? searchResults.value : store.books))

function openSearch() {
  searchOpen.value = true
}

function closeSearch() {
  store.query = ''
  searchOpen.value = false
}

const { prompt, ask } = usePrompt()

function quickAdd() {
  ask(t('library.addBook'), '', t('library.bookTitle'), (title) => {
    if (title.trim()) void addBook({ title })
  })
}

function newCabinet() {
  ask(t('library.newShelf'), '', t('library.shelfName'), (name) => {
    if (!name.trim()) return
    void addCabinet(name).then((cabinet) => {
      store.activeCabinetId = cabinet.id
    })
  })
}

function newShelfRow() {
  void addShelf(store.activeCabinetId)
}

function rename(cabinetId: string, current: string) {
  ask(t('library.renameShelf'), current, t('library.shelfName'), (name) => {
    if (name.trim()) void renameCabinet(cabinetId, name)
  })
}

function remove(cabinetId: string, name: string) {
  if (window.confirm(t('library.removeShelf', { name }))) void removeCabinet(cabinetId)
}

function openWoodPicker(shelf: Shelf) {
  store.activeCabinetId = shelf.cabinetId
  woodShelfId.value = shelf.id
}

function openBook(book: Book) {
  if (suppressClick) {
    suppressClick = false
    return
  }
  menuBookId.value = book.id
}

function openBookFromMenu(book: Book) {
  menuBookId.value = null
  store.activeBookId = book.id
}

function openQuotesFromMenu(book: Book) {
  menuBookId.value = null
  quotesBookId.value = book.id
}

// --- drag books between shelves ---------------------------------------------
// Any pointer type grabs a book as soon as it moves past a small slop, in any
// direction and without a hold delay. A tap opens the book menu.

const DRAG_SLOP = 8
const AUTO_SCROLL_EDGE = 44
const AUTO_SCROLL_SPEED = 14
const DROP_SETTLE_MS = 340

interface DragState {
  bookId: string
  x: number
  y: number
  /** Grab point inside the spine, so the grabbed book stays under the finger/cursor. */
  offsetX: number
  offsetY: number
}

const dragging = ref<DragState | null>(null)
const draggedBook = computed(() => (dragging.value ? bookById(dragging.value.bookId) : undefined))
/** Shelf and insertion index the grabbed book would land on if released now. */
const dropTarget = ref<{ shelfId: string; index: number } | null>(null)

interface DropSettle {
  bookId: string
  shelfId: string
  index: number
  /** Released ghost position in viewport coordinates. */
  left: number
  top: number
  /** Translation from the release point into the prepared shelf slot. */
  dx: number
  dy: number
  /** Set once the final slot has been measured and the flight may start. */
  ready: boolean
}

/** Ghost flying from where the finger let go into its shelf slot. */
const dropping = ref<DropSettle | null>(null)
useShelfReflow(() => !!dragging.value || !!dropping.value)
const droppingBook = computed(() => (dropping.value ? bookById(dropping.value.bookId) : undefined))
const dropGhost = computed(() => {
  const settle = dropping.value
  const book = droppingBook.value
  if (!settle || !book) return null
  return {
    shelfId: settle.shelfId,
    book,
    left: settle.left,
    top: settle.top,
    dx: settle.dx,
    dy: settle.dy,
    ready: settle.ready,
  }
})
/** The book that just landed is shown at once, without a fade from the ghost. */
const landedBookId = ref<string | null>(null)
let dropTimer = 0
let dropToken = 0

const ghostStyle = computed(() => {
  if (!dragging.value) return {}
  return {
    left: `${dragging.value.x - dragging.value.offsetX}px`,
    top: `${dragging.value.y - dragging.value.offsetY}px`,
  }
})

interface PressState {
  bookId: string
  pointerId: number
  pointerType: string
  x: number
  y: number
  lastX: number
  lastY: number
  offsetX: number
  offsetY: number
  /** A filtered tab blocks moving books; warn once when the user tries to grab one. */
  filterBlocked: boolean
  warned: boolean
  viewEl: HTMLElement | null
}

let press: PressState | null = null
let suppressClick = false
let scrollFrame = 0

function blockTouchScroll(event: TouchEvent) {
  if (dragging.value && event.cancelable) event.preventDefault()
}

function shelfAtPoint(x: number, y: number): HTMLElement | null {
  if (typeof document.elementsFromPoint !== 'function') return null
  for (const node of document.elementsFromPoint(x, y)) {
    if (!(node instanceof Element)) continue
    const shelf = node.closest<HTMLElement>('.shelf[data-shelf]')
    if (shelf?.dataset.shelf) return shelf
  }
  return null
}

function resolveDropTarget(
  x: number,
  y: number,
  bookId: string,
): { shelfId: string; index: number } | null {
  const shelfEl = shelfAtPoint(x, y)
  const shelfId = shelfEl?.dataset.shelf
  if (!shelfEl || !shelfId) return null
  const rects = [...shelfEl.querySelectorAll<HTMLElement>('[data-spine]')]
    .filter((el) => el.dataset.spine !== bookId)
    .map((el) => {
      const rect = el.getBoundingClientRect()
      return { left: rect.left, right: rect.right }
    })
  return { shelfId, index: insertIndexAt(x, rects) }
}

function updateDropTarget(x: number, y: number, bookId: string): void {
  const next = resolveDropTarget(x, y, bookId)
  const current = dropTarget.value
  if (next?.shelfId === current?.shelfId && next?.index === current?.index) return
  dropTarget.value = next
}

function dropTargetSpineRect(shelfId: string, bookId: string): DOMRect | null {
  const shelfEl = [...document.querySelectorAll<HTMLElement>('.shelf[data-shelf]')].find(
    (el) => el.dataset.shelf === shelfId,
  )
  if (!shelfEl) return null
  const spineEl = [...shelfEl.querySelectorAll<HTMLElement>('[data-spine]')].find(
    (el) => el.dataset.spine === bookId,
  )
  return spineEl?.getBoundingClientRect() ?? null
}

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function scheduleDropFallback(): void {
  if (dropTimer) window.clearTimeout(dropTimer)
  // Fallback for reduced-motion / environments that never fire animationend.
  dropTimer = window.setTimeout(finishDrop, DROP_SETTLE_MS + 120)
}

function startDropSettle(current: DragState, target: { shelfId: string; index: number }): void {
  const left = current.x - current.offsetX
  const top = current.y - current.offsetY
  const token = ++dropToken
  const settle: DropSettle = {
    bookId: current.bookId,
    shelfId: target.shelfId,
    index: target.index,
    left,
    top,
    dx: 0,
    dy: 0,
    ready: false,
  }
  dropping.value = settle
  dragging.value = null
  // Wait for the moved book to render in its final slot before measuring the
  // destination: the hover placeholder may be stale or absent when the pointer
  // was released on another shelf/index without a final pointermove.
  void nextTick().then(() => {
    if (token !== dropToken || !dropping.value) return
    const rect = dropTargetSpineRect(target.shelfId, current.bookId)
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      finishDrop()
      return
    }
    dropping.value = {
      ...settle,
      dx: rect.left - left,
      dy: rect.top - top,
      ready: true,
    }
    scheduleDropFallback()
  })
}

function finishDrop(): void {
  const settled = dropping.value
  if (!settled) return
  dropToken++
  if (dropTimer) {
    window.clearTimeout(dropTimer)
    dropTimer = 0
  }
  dropping.value = null
  landedBookId.value = settled.bookId
  const id = settled.bookId
  void nextTick().then(() => {
    if (landedBookId.value === id) landedBookId.value = null
  })
}

function onDropGhostEnd(): void {
  finishDrop()
}

onBeforeUnmount(() => {
  dropToken++
  if (dropTimer) window.clearTimeout(dropTimer)
  cleanupPress()
})

function edgeScrollDelta(position: number, start: number, end: number): number {
  if (position < start + AUTO_SCROLL_EDGE) {
    const ratio = Math.min(1, (start + AUTO_SCROLL_EDGE - position) / AUTO_SCROLL_EDGE)
    return -Math.ceil(AUTO_SCROLL_SPEED * ratio)
  }
  if (position > end - AUTO_SCROLL_EDGE) {
    const ratio = Math.min(1, (position - (end - AUTO_SCROLL_EDGE)) / AUTO_SCROLL_EDGE)
    return Math.ceil(AUTO_SCROLL_SPEED * ratio)
  }
  return 0
}

function autoScrollTick(): void {
  scrollFrame = 0
  const current = dragging.value
  if (!current) return
  let scrolled = false
  const view = press?.viewEl
  if (view) {
    const rect = view.getBoundingClientRect()
    const delta = edgeScrollDelta(current.y, rect.top, rect.bottom)
    if (delta) {
      view.scrollTop += delta
      scrolled = true
    }
  }
  if (scrolled) updateDropTarget(current.x, current.y, current.bookId)
  scrollFrame = requestAnimationFrame(autoScrollTick)
}

function beginDrag(): void {
  if (!press || dragging.value) return
  if (press.filterBlocked) {
    warnFilteredDrag()
    return
  }
  dragging.value = {
    bookId: press.bookId,
    x: press.lastX,
    y: press.lastY,
    offsetX: press.offsetX,
    offsetY: press.offsetY,
  }
  updateDropTarget(press.lastX, press.lastY, press.bookId)
  document.body.classList.add('book-dragging')
  tapFeedback(12)
  scrollFrame = requestAnimationFrame(autoScrollTick)
}

function warnFilteredDrag(): void {
  if (!press || press.warned) return
  press.warned = true
  suppressClick = true
  toast(t('library.dragOnlyAll'))
}

function cleanupPress(): void {
  cancelAnimationFrame(scrollFrame)
  scrollFrame = 0
  window.removeEventListener('pointermove', onDragMove)
  window.removeEventListener('pointerup', onDragUp)
  window.removeEventListener('pointercancel', onDragCancel)
  window.removeEventListener('touchmove', blockTouchScroll)
  document.body.classList.remove('book-dragging')
  dropTarget.value = null
  press = null
}

function onSpineDown(event: PointerEvent, book: Book) {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  if (dropping.value) finishDrop()
  cleanupPress()
  suppressClick = false
  const el =
    event.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : (event.target as Element | null)?.closest<HTMLElement>('.book')
  const rect = el?.getBoundingClientRect()
  const viewEl = el?.closest<HTMLElement>('.view') ?? null
  press = {
    bookId: book.id,
    pointerId: event.pointerId,
    pointerType: event.pointerType,
    x: event.clientX,
    y: event.clientY,
    lastX: event.clientX,
    lastY: event.clientY,
    offsetX: rect ? event.clientX - rect.left : 0,
    offsetY: rect ? event.clientY - rect.top : 0,
    // A filtered shelf hides some spines, so drop positions would not match the
    // real shelf order; moving stays disabled until the "Все" tab is back.
    filterBlocked: statusFilter.value !== 'all',
    warned: false,
    viewEl,
  }
  if (event.pointerType !== 'mouse') {
    // Spines use touch-action: none so a press can drag immediately in any
    // direction; block touchmove as well while the ghost follows the finger.
    window.addEventListener('touchmove', blockTouchScroll, { passive: false })
  }
  window.addEventListener('pointermove', onDragMove)
  window.addEventListener('pointerup', onDragUp)
  window.addEventListener('pointercancel', onDragCancel)
}

function onDragMove(event: PointerEvent) {
  if (!press || event.pointerId !== press.pointerId) return
  press.lastX = event.clientX
  press.lastY = event.clientY
  const dx = event.clientX - press.x
  const dy = event.clientY - press.y
  if (press.warned) return
  if (dragging.value) {
    dragging.value = {
      bookId: press.bookId,
      x: event.clientX,
      y: event.clientY,
      offsetX: press.offsetX,
      offsetY: press.offsetY,
    }
    updateDropTarget(event.clientX, event.clientY, press.bookId)
    return
  }
  if (Math.hypot(dx, dy) <= DRAG_SLOP) return
  // Lift at once, with no hold delay, in whatever direction the pointer moved.
  beginDrag()
}

function onDragUp(event: PointerEvent) {
  if (!press || event.pointerId !== press.pointerId) return
  const current = dragging.value ? { ...dragging.value, x: event.clientX, y: event.clientY } : null
  const target = current ? resolveDropTarget(current.x, current.y, current.bookId) : null
  const sourceItem = current
    ? store.items.find((item) => item.bookId === current.bookId)
    : undefined
  const book = current ? bookById(current.bookId) : undefined
  const sameShelf = !!target && sourceItem?.shelfId === target.shelfId
  const allowed =
    !!target &&
    (sameShelf || !!(book && canPlaceBookOnShelf(target.shelfId, book, current?.bookId)))
  cleanupPress()
  if (!current) return
  suppressClick = true
  if (target && !allowed) {
    dragging.value = null
    toast(t('shelf.full'))
    return
  }
  if (target) void moveBook(current.bookId, target.shelfId, target.index)
  if (target && !prefersReducedMotion()) {
    startDropSettle(current, target)
  } else {
    dragging.value = null
  }
}

function onDragCancel() {
  cleanupPress()
  dragging.value = null
}
</script>

<template>
  <div class="view library">
    <LibraryHeader
      :wide="wide"
      :cabinets="orderedCabinets"
      :columns="columns"
      :group-index="groupIndex"
      :active-cabinet="activeCabinet"
      :cabinet-book-count="cabinetBookCount"
      :search-open="searchOpen"
      @update:group-index="selectGroup"
      @open-picker="pickerOpen = true"
      @open-search="openSearch"
      @close-search="closeSearch"
      @scan="store.view = 'scan'"
    />

    <SegmentedControl
      v-if="!searchOpen"
      v-model="statusFilter"
      class="library__tabs"
      role="tablist"
      :options="statusTabOptions"
    />

    <div v-if="searchOpen" class="library__results">
      <button
        v-for="book in visibleBooks"
        :key="book.id"
        type="button"
        class="result"
        @click="openBook(book)"
      >
        <span class="result__thumb">
          <BookFace :book="book" />
        </span>
        <span class="result__text">
          <span class="result__title">{{ book.title }}</span>
          <span v-if="book.author" class="result__author">{{ book.author }}</span>
        </span>
      </button>
      <p v-if="!visibleBooks.length" class="library__nothing">{{ t('library.nothing') }}</p>
    </div>

    <div v-else class="library__shelves" :class="{ 'library__shelves--wide': wide }">
      <CabinetPanel
        v-for="cabinet in visibleCabinets"
        :key="cabinet.id"
        :cabinet="cabinet"
        :shelves="cabinetShelves(cabinet.id)"
        :show-header="wide"
        :active="cabinet.id === store.activeCabinetId"
        :scale="scale"
        :dragging-book="draggedBook"
        :drop-target="dropTarget"
        :drop-ghost="dropGhost"
        :settling-book-id="dropping?.bookId ?? null"
        :landed-book-id="landedBookId"
        :status-filter="statusFilter"
        @activate="store.activeCabinetId = cabinet.id"
        @open="openBook"
        @spine-down="onSpineDown"
        @drop-ghost-end="onDropGhostEnd"
        @wood-press="openWoodPicker"
        @edit="openCabinetSettings(cabinet)"
      />
    </div>

    <Teleport to="body">
      <AddFab
        v-if="!searchOpen"
        @new-book="quickAdd"
        @new-shelf="newShelfRow"
        @new-cabinet="newCabinet"
      />
      <Transition :name="dropping ? 'drag-ghost-none' : 'drag-ghost'">
        <div v-if="dragging && draggedBook" class="drag-ghost" :style="ghostStyle">
          <BookSpine :book="draggedBook" :scale="scale" floating />
        </div>
      </Transition>
    </Teleport>

    <ShelfPicker
      :open="pickerOpen"
      @close="pickerOpen = false"
      @create="newCabinet"
      @rename="(cabinet) => rename(cabinet.id, cabinet.name)"
      @remove="(cabinet) => remove(cabinet.id, cabinet.name)"
    />

    <ShelfWoodPicker :open="!!woodShelf" :shelf="woodShelf" @close="woodShelfId = null" />

    <BookContextMenu
      :open="!!menuBook"
      :book="menuBook"
      @close="menuBookId = null"
      @open-book="openBookFromMenu"
      @open-quotes="openQuotesFromMenu"
    />
    <BookQuotesModal
      :open="!!quotesBook"
      :book="quotesBook"
      @close="quotesBookId = null"
    />

    <PromptDialog
      :open="prompt.open"
      :title="prompt.title"
      :value="prompt.value"
      :placeholder="prompt.placeholder"
      @close="prompt.open = false"
      @confirm="prompt.onConfirm"
    />
  </div>
</template>
