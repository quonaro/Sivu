<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { tapFeedback } from '../haptics'
import { clampIndex, shelfRowHeight, shelfSpineBox } from '../shelf'
import { shelfBooks } from '../store'
import type { Book, BookStatus, Shelf } from '../types'
import { useSmoothHeight } from '../useSmoothHeight'
import { shelfWoodStyle } from '../wood'
import BookSpine from './BookSpine.vue'

const props = withDefaults(
  defineProps<{
    shelf: Shelf
    active: boolean
    /** Viewport book scale tier shared by shelf books and drag ghosts. */
    scale?: number
    /** Uniform cabinet row height; defaults to the default-book height at `scale`. */
    rowHeight?: number
    draggingBook?: Book | null
    /** Insertion index into the shelf without the grabbed book, only for the hovered shelf. */
    dropIndex?: number | null
    /** Released ghost rendered inside the target slot so neighbours stack naturally. */
    dropGhost?: {
      book: Book
      left: number
      top: number
      dx: number
      dy: number
      ready: boolean
    } | null
    /** Book flying from the released ghost into its slot; keep the shelf copy hidden. */
    settlingBookId?: string | null
    /** Just-landed book: reveal the shelf copy without a fade while the ghost goes away. */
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
}>()

const { t } = useI18n()
// Every book stays mounted: filtered and grabbed books collapse their slot
// width to zero so neighbours glide together instead of popping and reflowing.
// While dragging over a shelf the grabbed book's hidden slot is moved to the
// drop index and kept at full width, so the neighbours part around it and the
// prepared space follows the pointer until the book is dropped.
const books = computed(() => shelfBooks(props.shelf.id))

const wrapEl = ref<HTMLElement | null>(null)
const rowEl = ref<HTMLElement | null>(null)
// When the row grows/shrinks (first book arrives, tallest book leaves), glide
// the wrapper height so the shelves below move smoothly instead of jumping.
useSmoothHeight(wrapEl, rowEl)

// Every shelf in a cabinet keeps the same fixed row height, sized for the
// tallest book that cabinet holds, so rows never depend on filtered/dragged
// neighbours while staying as dense as the cabinet's books allow.
const rowStyle = computed(() => ({
  minHeight: `${props.rowHeight ?? shelfRowHeight(props.scale)}px`,
}))

const layoutBooks = computed<Book[]>(() => {
  const list = books.value
  const dragged = props.draggingBook
  if (!dragged || props.dropIndex == null) return list
  const without = list.filter((book) => book.id !== dragged.id)
  const index = clampIndex(props.dropIndex, without.length)
  return [...without.slice(0, index), dragged, ...without.slice(index)]
})

function matchesFilter(book: Book): boolean {
  const filter = props.statusFilter
  return !filter || filter === 'all' || book.status === filter
}

function isLifted(book: Book): boolean {
  return book.id === props.draggingBook?.id
}

function isSettling(book: Book): boolean {
  return book.id === props.settlingBookId
}

function isLanded(book: Book): boolean {
  return book.id === props.landedBookId
}

function isVisible(book: Book): boolean {
  return matchesFilter(book) && !isLifted(book) && !isSettling(book)
}

// The ambient row shadow sits behind the whole track, including the prepared
// gap left by a lifted/settling book. Hide it while a book is in the air so a
// lone book does not leave its blurred shadow hanging on the wallpaper.
const hasLiftedBook = computed(() =>
  layoutBooks.value.some((book) => isLifted(book) || isSettling(book)),
)
// The shadow also stretches across the track's full height even when every
// slot collapses to zero width (filter hides all books, or the only book was
// lifted). A zero-width track still paints ::before as a tall blurred blob in
// the middle of the shelf, so only show it when some spine is on the shelf.
const hasVisibleBook = computed(() => layoutBooks.value.some((book) => isVisible(book)))

function slotStyle(book: Book) {
  const width =
    !matchesFilter(book) || (isLifted(book) && props.dropIndex == null)
      ? 0
      : shelfSpineBox(book.pages, book.size, props.scale).width
  return { width: `${width}px` }
}

function onSpineDown(event: PointerEvent, book: Book) {
  if (matchesFilter(book)) emit('spineDown', event, book)
}

function onOpen(book: Book) {
  if (matchesFilter(book)) emit('open', book)
}

function dropGhostStyle(ghost: NonNullable<typeof props.dropGhost>) {
  return {
    left: `${ghost.left}px`,
    top: `${ghost.top}px`,
    '--drop-x': `${ghost.dx}px`,
    '--drop-y': `${ghost.dy}px`,
  }
}

function onDropGhostEnd(event: AnimationEvent) {
  if (event.target !== event.currentTarget) return
  emit('dropGhostEnd')
}

const plankStyle = computed(() => shelfWoodStyle(props.shelf.wood))

// Press-and-hold on the empty shelf / plank (not on a book, which drags)
// opens the wood finish modal. Movement cancels the hold so scrolling the
// page works as usual.
const HOLD_MS = 420
const HOLD_SLOP = 8

let hold: { pointerId: number; x: number; y: number; timer: number } | null = null
let holdFired = false

function removeHoldListeners(): void {
  window.removeEventListener('pointermove', onHoldMove)
  window.removeEventListener('pointerup', clearHold)
  window.removeEventListener('pointercancel', clearHold)
}

function clearHold(): void {
  if (hold) {
    window.clearTimeout(hold.timer)
    hold = null
  }
  removeHoldListeners()
}

function onHoldMove(event: PointerEvent): void {
  if (!hold || event.pointerId !== hold.pointerId) return
  if (Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > HOLD_SLOP) clearHold()
}

function fireHold(): void {
  if (!hold) return
  hold = null
  removeHoldListeners()
  holdFired = true
  tapFeedback(10)
  emit('woodPress', props.shelf)
}

function onShelfPointerDown(event: PointerEvent): void {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  const target = event.target instanceof Element ? event.target : null
  if (target?.closest('.book')) return
  clearHold()
  holdFired = false
  const pointerId = event.pointerId
  hold = {
    pointerId,
    x: event.clientX,
    y: event.clientY,
    timer: window.setTimeout(() => {
      if (!hold || hold.pointerId !== pointerId) return
      fireHold()
    }, HOLD_MS),
  }
  window.addEventListener('pointermove', onHoldMove)
  window.addEventListener('pointerup', clearHold)
  window.addEventListener('pointercancel', clearHold)
}

function onShelfClick(): void {
  if (holdFired) {
    holdFired = false
    return
  }
  emit('activate')
}

onBeforeUnmount(clearHold)
</script>

<template>
  <div ref="wrapEl" class="shelf-wrap">
    <section
      class="shelf"
      :class="{ 'shelf--active': active }"
      :data-shelf="shelf.id"
      @pointerdown="onShelfPointerDown"
      @contextmenu.prevent
      @click="onShelfClick"
    >
      <div class="shelf__books">
        <div ref="rowEl" class="shelf__row" :style="rowStyle">
          <TransitionGroup
            name="shelf"
            tag="div"
            class="shelf__books-track"
            :class="{ 'shelf__books-track--lifting': hasLiftedBook, 'shelf__books-track--empty': !hasVisibleBook }"
          >
            <div
              v-for="book in layoutBooks"
              :key="book.id"
              class="book-slot"
              :class="{
                'book-slot--filtered': !matchesFilter(book),
                'book-slot--lifted': isLifted(book),
                'book-slot--settling': isSettling(book),
                'book-slot--landed': isLanded(book),
              }"
              :style="slotStyle(book)"
              :inert="!isVisible(book) || undefined"
              :aria-hidden="!isVisible(book) || undefined"
            >
              <BookSpine
                :book="book"
                :scale="scale"
                @pointerdown="onSpineDown($event, book)"
                @click.stop="onOpen(book)"
              />
              <div
                v-if="isSettling(book) && dropGhost?.book.id === book.id"
                class="drag-ghost drag-ghost--dropping"
                :class="{ 'drag-ghost--flying': dropGhost.ready }"
                :style="dropGhostStyle(dropGhost)"
                @animationend="onDropGhostEnd"
              >
                <BookSpine :book="dropGhost.book" :scale="scale" floating />
              </div>
            </div>
          </TransitionGroup>
          <div class="shelf__plank" :style="plankStyle" aria-hidden="true">
            <div class="shelf__plank-body">
              <div class="shelf__plank-face shelf__plank-face--top" />
              <div class="shelf__plank-face shelf__plank-face--front" />
              <div class="shelf__plank-face shelf__plank-face--right" />
            </div>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
