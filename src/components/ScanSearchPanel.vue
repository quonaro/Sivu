<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { browseBooks, lookupByISBN, searchBooks, toISBN13, type Metadata } from '../metadata'
import AppIcon from './AppIcon.vue'
import BookResultList from './BookResultList.vue'
import Modal from './Modal.vue'

const props = defineProps<{ open: boolean }>()

const emit = defineEmits<{
  close: []
  pick: [meta: Metadata]
}>()

const { t } = useI18n()

const query = ref('')
const results = ref<Metadata[]>([])
const browse = ref<Metadata[]>([])
const loadingBrowse = ref(true)
const searching = ref(false)
const showingBrowse = ref(true)
const message = ref('')

const browseHeading = computed(
  () => showingBrowse.value && !query.value.trim() && results.value.length > 0,
)

let searchToken = 0
let browseToken = 0

async function loadBrowse(): Promise<void> {
  const token = ++browseToken
  loadingBrowse.value = true
  let found: Metadata[] = []
  try {
    found = await browseBooks()
  } catch {
    found = []
  }
  if (token !== browseToken) return
  browse.value = found
  loadingBrowse.value = false
  if (!query.value.trim() && !searching.value) {
    results.value = found
    showingBrowse.value = true
    if (!found.length) message.value = t('scan.browseFailed')
  }
}

function reset(): void {
  browseToken++
  searchToken++
  query.value = ''
  results.value = []
  browse.value = []
  loadingBrowse.value = false
  searching.value = false
  showingBrowse.value = true
  message.value = ''
}

// The modal is mounted with the scanner: load the starter list only when it
// opens and drop the previous query/results when it closes, like the previous
// full-screen search page did on mount/unmount.
watch(
  () => props.open,
  (open) => {
    if (open) {
      reset()
      void loadBrowse()
    } else {
      reset()
    }
  },
  { immediate: true },
)

watch(query, (value) => {
  message.value = ''
  if (!value.trim() && !searching.value) {
    results.value = browse.value
    showingBrowse.value = true
  }
})

async function runSearch(): Promise<void> {
  const q = query.value.trim()
  if (!q || searching.value) return
  const token = ++searchToken
  searching.value = true
  showingBrowse.value = false
  message.value = ''
  results.value = []
  try {
    let found: Metadata[] = []
    if (toISBN13(q)) {
      const meta = await lookupByISBN(q)
      if (meta) found = [meta]
    } else {
      found = await searchBooks(q)
    }
    if (token !== searchToken) return
    results.value = found
    if (!found.length) message.value = t('scan.notFound')
  } catch {
    if (token === searchToken) message.value = t('scan.offline')
  } finally {
    if (token === searchToken) searching.value = false
  }
}
</script>

<template>
  <Modal
    :open="open"
    :title="t('scan.searchTitle')"
    class="scan__search-modal"
    @close="emit('close')"
  >
    <template #header>
      <button
        type="button"
        class="icon-btn scan__search-close"
        :aria-label="t('scan.cancel')"
        @click="emit('close')"
      >
        <AppIcon name="close" />
      </button>
    </template>

    <div class="scan__search">
      <form class="scan__search-form" @submit.prevent="runSearch">
        <input
          v-model="query"
          class="scan__search-input"
          type="search"
          :placeholder="t('scan.searchPlaceholder')"
          :aria-label="t('scan.searchPlaceholder')"
          enterkeyhint="search"
          autofocus
        />
        <button
          type="submit"
          class="btn scan__search-submit"
          :disabled="searching || !query.trim()"
        >
          <AppIcon name="search" />
          {{ searching ? t('scan.searching') : t('scan.find') }}
        </button>
      </form>

      <p v-if="browseHeading" class="scan__browse-title">{{ t('scan.browseTitle') }}</p>
      <p v-else-if="loadingBrowse && !results.length" class="scan__message">
        {{ t('scan.loadingList') }}
      </p>
      <p v-if="message" class="scan__message">{{ message }}</p>

      <BookResultList :results="results" @pick="emit('pick', $event)" />
    </div>
  </Modal>
</template>
