<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { coverFor } from '../art'
import { resolveCoverTexture } from '../material'
import { isCustomPageColor, resolvePageColor } from '../pageColor'
import { removeBook, setStatus } from '../store'
import { useStatusOptions } from '../status'
import type { Book, BookStatus } from '../types'
import AppIcon from './AppIcon.vue'
import BookMaterialPicker from './BookMaterialPicker.vue'
import BookPageColorPicker from './BookPageColorPicker.vue'
import Modal from './Modal.vue'
import SegmentedControl from './SegmentedControl.vue'

const props = defineProps<{
  open: boolean
  book: Book | null
}>()

const emit = defineEmits<{
  close: []
  openBook: [book: Book]
  openQuotes: [book: Book]
}>()

const { t } = useI18n()
const statusOptions = useStatusOptions()
const confirmDelete = ref(false)
const materialOpen = ref(false)
const pageColorOpen = ref(false)
const material = computed(() => resolveCoverTexture(props.book?.coverTexture))
const pageColor = computed(() => resolvePageColor(props.book?.pageColor))
const pageColorLabel = computed(() =>
  isCustomPageColor(pageColor.value)
    ? t('book.pageColors.custom.title')
    : t(`book.pageColors.${pageColor.value}.title`),
)

const readPercent = computed(() => {
  const book = props.book
  if (!book) return 0
  if (!book.pages || book.pages <= 0) return book.status === 'finished' ? 100 : 0
  const current = book.currentPage ?? 0
  return Math.min(100, Math.max(0, Math.round((current / book.pages) * 100)))
})

watch(
  () => [props.open, props.book?.id] as const,
  () => {
    confirmDelete.value = false
    materialOpen.value = false
    pageColorOpen.value = false
  },
)

function openBook() {
  if (props.book) emit('openBook', props.book)
}

function openQuotes() {
  if (props.book) emit('openQuotes', props.book)
}

function pickStatus(status: BookStatus) {
  if (!props.book) return
  void setStatus(props.book.id, status)
}

function onDelete() {
  if (!props.book) return
  if (!confirmDelete.value) {
    confirmDelete.value = true
    return
  }
  const id = props.book.id
  void removeBook(id)
  emit('close')
}
</script>

<template>
  <Modal :open="open && !!book" :label="book?.title" @close="emit('close')">
    <div v-if="book" class="context-menu">
      <header class="sheet__head context-menu__head">
        <button
          type="button"
          class="sheet__preview"
          :aria-label="t('book.open')"
          :title="t('book.open')"
          @click="openBook"
        >
          <img v-if="book.spine || book.cover" :src="book.spine || book.cover" alt="" />
          <img v-else :src="coverFor(book.id)" alt="" />
        </button>
        <div class="sheet__meta">
          <h2 class="context-menu__title">{{ book.title }}</h2>
          <p v-if="book.author" class="context-menu__author">{{ book.author }}</p>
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
        </div>
      </header>

      <SegmentedControl
        class="status-segmented context-menu__statuses"
        :model-value="book.status"
        :options="statusOptions"
        :aria-label="t('book.status')"
        @change="pickStatus"
      />

      <div class="context-menu__actions">
        <button type="button" class="context-menu__item" @click="openBook">
          <AppIcon name="book" />
          <span>{{ t('book.open') }}</span>
        </button>
        <button type="button" class="context-menu__item" @click="openQuotes">
          <AppIcon name="quote" />
          <span>{{ t('book.quotes') }}</span>
        </button>
        <button type="button" class="context-menu__item" @click="materialOpen = true">
          <AppIcon name="material" />
          <span>{{ t('book.material') }}</span>
          <em class="context-menu__value">{{ t(`book.materials.${material}.title`) }}</em>
        </button>
        <button type="button" class="context-menu__item" @click="pageColorOpen = true">
          <AppIcon name="book-open" />
          <span>{{ t('book.pageColor') }}</span>
          <em class="context-menu__value">{{ pageColorLabel }}</em>
        </button>
        <button
          type="button"
          class="context-menu__item context-menu__item--danger"
          @click="onDelete"
        >
          <AppIcon name="trash" />
          <span>{{ confirmDelete ? t('book.deleteConfirm') : t('book.delete') }}</span>
        </button>
      </div>
    </div>
  </Modal>
  <BookMaterialPicker :open="materialOpen" :book="book" @close="materialOpen = false" />
  <BookPageColorPicker :open="pageColorOpen" :book="book" @close="pageColorOpen = false" />
</template>
