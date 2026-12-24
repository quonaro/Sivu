<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { Metadata } from '../metadata'
import { useStatusOptions } from '../status'
import type { BookStatus } from '../types'
import AppIcon from './AppIcon.vue'
import BookPhotoHint from './BookPhotoHint.vue'
import BookResultList from './BookResultList.vue'
import SegmentedControl from './SegmentedControl.vue'

const { t } = useI18n()
const statusOptions = useStatusOptions()

const title = defineModel<string>('title', { required: true })
const author = defineModel<string>('author', { required: true })
const pages = defineModel<number | undefined>('pages')
const status = defineModel<BookStatus>('status', { required: true })

const props = defineProps<{
  results: Metadata[]
  lookupMessage: string
  formError: boolean
  canSave: boolean
}>()

const emit = defineEmits<{
  'find-book': []
  pick: [meta: Metadata]
  save: []
  'clear-error': []
}>()

function pickResult(meta: Metadata): void {
  emit('pick', meta)
}
</script>

<template>
  <div class="scan__sheet">
    <BookPhotoHint />

    <div class="scan__fields">
      <label class="field">
        <span>{{ t('scan.title') }}</span>
        <input
          v-model="title"
          :placeholder="t('scan.titlePlaceholder')"
          @input="emit('clear-error')"
        />
      </label>
      <label class="field">
        <span>{{ t('scan.author') }}</span>
        <input v-model="author" :placeholder="t('scan.authorPlaceholder')" />
      </label>
      <label class="field">
        <span>{{ t('book.pages') }}</span>
        <input v-model.number="pages" type="number" min="1" />
      </label>
    </div>

    <SegmentedControl
      v-model="status"
      class="status-segmented"
      :options="statusOptions"
      :aria-label="t('book.status')"
    />

    <p v-if="props.lookupMessage" class="scan__message">{{ props.lookupMessage }}</p>

    <BookResultList :results="props.results" @pick="pickResult" />

    <p v-if="props.formError" class="scan__error">{{ t('scan.titleRequired') }}</p>

    <div class="scan__actions">
      <button type="button" class="btn btn--ghost" @click="emit('find-book')">
        <AppIcon name="search" />
        {{ t('scan.findBook') }}
      </button>
      <button type="button" class="btn scan__save" :disabled="!props.canSave" @click="emit('save')">
        <AppIcon name="plus" />
        {{ t('scan.addToShelf') }}
      </button>
    </div>
  </div>
</template>
