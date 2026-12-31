<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { enhanceBookPhotos } from '../bookPhotos'
import {
  BOOK_SIZE_LIMITS,
  normalizeBookSize,
  resolveBookSize,
  sizeWithThicknessFromPages,
} from '../bookSize'
import { resolveCoverTexture } from '../material'
import { isCustomPageColor, resolvePageColor } from '../pageColor'
import {
  activeBook,
  removeBook,
  setProgress,
  setStatus,
  shelfById,
  store,
  updateBook,
} from '../store'
import type { CoverSide } from '../three/bookTexture'
import type { BookSize, BookStatus } from '../types'
import { useStatusOptions } from '../status'
import AppIcon from './AppIcon.vue'
import Book3D from './Book3D.vue'
import BookMaterialPicker from './BookMaterialPicker.vue'
import BookPageColorPicker from './BookPageColorPicker.vue'
import BookPhotoHint from './BookPhotoHint.vue'
import CabinetPicker from './CabinetPicker.vue'
import Modal from './Modal.vue'
import SegmentedControl from './SegmentedControl.vue'

const { t } = useI18n()

const statusOptions = useStatusOptions()
const confirmDelete = ref(false)
const enhancingPhotos = ref(false)
const materialOpen = ref(false)
const pageColorOpen = ref(false)
const cabinetOpen = ref(false)
const storedSize = computed(() => resolveBookSize(activeBook.value?.size))
// Slider drags update the preview immediately; the row is saved on release.
const sizeDraft = reactive<Partial<BookSize>>({})
const size = computed<BookSize>(() => ({ ...storedSize.value, ...sizeDraft }))
const material = computed(() => resolveCoverTexture(activeBook.value?.coverTexture))
const pageColor = computed(() => resolvePageColor(activeBook.value?.pageColor))
const pageColorLabel = computed(() =>
  isCustomPageColor(pageColor.value)
    ? t('book.pageColors.custom.title')
    : t(`book.pageColors.${pageColor.value}.title`),
)
const SIZE_CONTROLS: Array<{
  field: keyof BookSize
  label: string
  min: number
  max: number
}> = [
  { field: 'width', label: 'book.width', ...BOOK_SIZE_LIMITS.width },
  { field: 'height', label: 'book.height', ...BOOK_SIZE_LIMITS.height },
  { field: 'thickness', label: 'book.thickness', ...BOOK_SIZE_LIMITS.thickness },
]

const readPercent = computed(() => {
  const book = activeBook.value
  if (!book) return 0
  if (!book.pages || book.pages <= 0) return book.status === 'finished' ? 100 : 0
  const current = book.currentPage ?? 0
  return Math.min(100, Math.max(0, Math.round((current / book.pages) * 100)))
})
const shelfId = computed(
  () => store.items.find((i) => i.bookId === store.activeBookId)?.shelfId ?? '',
)
const cabinetId = computed(() => (shelfId.value ? (shelfById(shelfId.value)?.cabinetId ?? '') : ''))
const cabinetName = computed(
  () => store.cabinets.find((cabinet) => cabinet.id === cabinetId.value)?.name,
)

function clearSizeDraft() {
  delete sizeDraft.width
  delete sizeDraft.height
  delete sizeDraft.thickness
}

watch(
  () => store.activeBookId,
  () => {
    confirmDelete.value = false
    materialOpen.value = false
    pageColorOpen.value = false
    cabinetOpen.value = false
    clearSizeDraft()
  },
)
watch(
  () => activeBook.value?.size,
  () => clearSizeDraft(),
)

function close() {
  store.activeBookId = null
}

function onTitle(event: Event) {
  const title = (event.target as HTMLInputElement).value.trim()
  if (activeBook.value && title) void updateBook(activeBook.value.id, { title })
}

function onAuthor(event: Event) {
  if (activeBook.value) {
    void updateBook(activeBook.value.id, {
      author: (event.target as HTMLInputElement).value.trim() || undefined,
    })
  }
}

function onPage(event: Event) {
  if (activeBook.value) {
    void setProgress(activeBook.value.id, Number((event.target as HTMLInputElement).value) || 0)
  }
}

function onStatus(status: BookStatus) {
  if (activeBook.value) void setStatus(activeBook.value.id, status)
}

function onPages(event: Event) {
  const pages = Number((event.target as HTMLInputElement).value) || undefined
  const book = activeBook.value
  if (!book) return
  // Editing the page count recomputes thickness; a manual thickness edit in the
  // size row still wins until the page count changes again.
  if (pages) void updateBook(book.id, { pages, size: sizeWithThicknessFromPages(book.size, pages) })
  else void updateBook(book.id, { pages })
}

function onSizeInput(field: keyof BookSize, event: Event) {
  const value = Number((event.target as HTMLInputElement).value)
  if (!Number.isFinite(value) || value <= 0) return
  const next = normalizeBookSize({ ...size.value, [field]: value })
  if (next) sizeDraft[field] = next[field]
}

function onSize(field: keyof BookSize, event: Event) {
  if (!activeBook.value) return
  const value = Number((event.target as HTMLInputElement).value)
  if (!Number.isFinite(value) || value <= 0) return
  const next = normalizeBookSize({ ...size.value, [field]: value })
  if (!next) return
  clearSizeDraft()
  void updateBook(activeBook.value.id, { size: next })
}

// Tapping a face/spine opens the app scanner directly for this book photo;
// the gallery option lives inside the scanner.
function openPhotoScanner(side: CoverSide | 'spine') {
  const book = activeBook.value
  if (!book) return
  store.photoEdit = { bookId: book.id, side }
  store.activeBookId = null
  store.view = 'scan'
}

function pickCover(side: CoverSide) {
  openPhotoScanner(side)
}

function pickSpine() {
  openPhotoScanner('spine')
}

const hasPhotos = computed(() =>
  Boolean(activeBook.value?.cover || activeBook.value?.coverBack || activeBook.value?.spine),
)

async function enhancePhotos() {
  const book = activeBook.value
  if (!book || enhancingPhotos.value) return
  enhancingPhotos.value = true
  try {
    const next = await enhanceBookPhotos(book)
    if (next.changed) {
      await updateBook(book.id, {
        cover: next.cover,
        coverBack: next.coverBack,
        spine: next.spine,
      })
    }
  } finally {
    enhancingPhotos.value = false
  }
}

async function deleteBook() {
  if (!activeBook.value) return
  await removeBook(activeBook.value.id)
  confirmDelete.value = false
}
</script>

<template>
  <Modal :open="!!activeBook" @close="close">
    <template v-if="activeBook">
      <div class="sheet__book3d">
        <Book3D
          :spine="activeBook.spine"
          :cover="activeBook.cover"
          :cover-back="activeBook.coverBack"
          :title="activeBook.title"
          :author="activeBook.author"
          :size="size"
          :cover-texture="material"
          :page-color="pageColor"
          :render-quality="store.settings.renderQuality"
          :cover-quality="store.settings.coverQuality"
          @pick-cover="pickCover"
          @pick-spine="pickSpine"
        />
        <BookPhotoHint />
        <button
          v-if="hasPhotos"
          type="button"
          class="sheet__enhance"
          :disabled="enhancingPhotos"
          @click="enhancePhotos"
        >
          {{ enhancingPhotos ? t('book.enhancingPhotos') : t('book.enhancePhotos') }}
        </button>
      </div>

      <header class="sheet__head">
        <div class="sheet__meta">
          <input class="sheet__title" :value="activeBook.title" @change="onTitle" />
          <input
            class="sheet__author"
            :value="activeBook.author"
            :placeholder="t('book.author')"
            @change="onAuthor"
          />
          <div
            class="sheet__progress"
            role="progressbar"
            :aria-label="t('book.readingProgress')"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-valuenow="readPercent"
          >
            <span class="sheet__progress-track">
              <span class="sheet__progress-fill" :style="{ width: `${readPercent}%` }" />
            </span>
            <b>{{ readPercent }}%</b>
          </div>
          <p v-if="activeBook.isbn13" class="sheet__isbn">ISBN {{ activeBook.isbn13 }}</p>
        </div>
      </header>

      <SegmentedControl
        class="status-segmented"
        :model-value="activeBook.status"
        :options="statusOptions"
        :aria-label="t('book.status')"
        @change="onStatus"
      />

      <div class="sheet__grid">
        <label class="field">
          <span>{{ t('book.progress') }}</span>
          <span class="field__row">
            <input
              type="number"
              min="0"
              :max="activeBook.pages"
              :value="activeBook.currentPage ?? 0"
              @change="onPage"
            />
            <em v-if="activeBook.pages">{{ t('book.ofPages', { pages: activeBook.pages }) }}</em>
          </span>
        </label>
        <label class="field">
          <span>{{ t('book.pages') }}</span>
          <input type="number" min="1" :value="activeBook.pages" @change="onPages" />
        </label>
        <div class="field field--wide">
          <span>{{ t('book.size') }}</span>
          <div class="size-sliders">
            <div v-for="control in SIZE_CONTROLS" :key="control.field" class="size-slider">
              <div class="size-slider__head">
                <span>{{ t(control.label) }}</span>
                <span class="size-slider__value">
                  <input
                    type="number"
                    :min="control.min"
                    :max="control.max"
                    :value="size[control.field]"
                    :aria-label="t(control.label)"
                    @change="onSize(control.field, $event)"
                  />
                  <em>мм</em>
                </span>
              </div>
              <input
                class="size-slider__range"
                type="range"
                :min="control.min"
                :max="control.max"
                step="1"
                :value="size[control.field]"
                :aria-label="t(control.label)"
                @input="onSizeInput(control.field, $event)"
                @change="onSize(control.field, $event)"
              />
            </div>
          </div>
        </div>
        <div class="field field--wide">
          <span>{{ t('book.material') }}</span>
          <button type="button" class="field__button" @click="materialOpen = true">
            <span>{{ t(`book.materials.${material}.title`) }}</span>
            <AppIcon name="chevron-down" />
          </button>
        </div>
        <div class="field field--wide">
          <span>{{ t('book.pageColor') }}</span>
          <button
            type="button"
            class="field__button sheet__page-color-button"
            @click="pageColorOpen = true"
          >
            <span>{{ pageColorLabel }}</span>
            <AppIcon name="chevron-down" />
          </button>
        </div>
        <div class="field field--wide">
          <span>{{ t('book.shelf') }}</span>
          <button
            type="button"
            class="field__button sheet__cabinet-button"
            @click="cabinetOpen = true"
          >
            <span>{{ cabinetName ?? t('shelf.fallback') }}</span>
            <AppIcon name="chevron-down" />
          </button>
        </div>
      </div>

      <button
        type="button"
        class="btn btn--danger"
        @click="confirmDelete ? deleteBook() : (confirmDelete = true)"
      >
        {{ confirmDelete ? t('book.deleteConfirm') : t('book.delete') }}
      </button>
    </template>
  </Modal>
  <BookMaterialPicker :open="materialOpen" :book="activeBook ?? null" @close="materialOpen = false" />
  <BookPageColorPicker
    :open="pageColorOpen"
    :book="activeBook ?? null"
    @close="pageColorOpen = false"
  />
  <CabinetPicker :open="cabinetOpen" :book="activeBook ?? null" @close="cabinetOpen = false" />
</template>
