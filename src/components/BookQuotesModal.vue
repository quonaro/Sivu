<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { addQuote, bookQuotes, removeQuote } from '../store'
import type { Book } from '../types'
import AppIcon from './AppIcon.vue'
import Modal from './Modal.vue'

const props = defineProps<{
  open: boolean
  book: Book | null
}>()

const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const quoteText = ref('')
const quotePage = ref<number | undefined>()
const quoteInput = ref<HTMLTextAreaElement | null>(null)
const quotes = computed(() => (props.book ? bookQuotes(props.book.id) : []))

const QUOTE_MIN_ROWS = 2
const QUOTE_MAX_ROWS = 7
const QUOTE_FALLBACK_LINE_HEIGHT = 20

function resizeQuoteInput(): void {
  const el = quoteInput.value
  if (!el) return
  const style = window.getComputedStyle(el)
  const lineHeight = Number.parseFloat(style.lineHeight) || QUOTE_FALLBACK_LINE_HEIGHT
  const padding =
    (Number.parseFloat(style.paddingTop) || 0) + (Number.parseFloat(style.paddingBottom) || 0)
  const border =
    (Number.parseFloat(style.borderTopWidth) || 0) +
    (Number.parseFloat(style.borderBottomWidth) || 0)
  const minHeight = lineHeight * QUOTE_MIN_ROWS + padding + border
  const maxHeight = lineHeight * QUOTE_MAX_ROWS + padding + border
  el.style.height = 'auto'
  const contentHeight = el.scrollHeight + border
  el.style.height = `${Math.min(maxHeight, Math.max(minHeight, contentHeight))}px`
  el.style.overflowY = contentHeight > maxHeight ? 'auto' : 'hidden'
}

onMounted(resizeQuoteInput)
watch(quoteText, () => {
  void nextTick(resizeQuoteInput)
})

watch(
  () => [props.open, props.book?.id] as const,
  () => {
    quoteText.value = ''
    quotePage.value = undefined
    void nextTick(resizeQuoteInput)
  },
)

async function saveQuote() {
  if (!props.book || !quoteText.value.trim()) return
  await addQuote(props.book.id, quoteText.value, quotePage.value || undefined)
  quoteText.value = ''
  quotePage.value = undefined
}
</script>

<template>
  <Modal :open="open && !!book" :title="t('book.quotes')" @close="emit('close')">
    <div v-if="book" class="quotes quotes--modal">
      <p class="quotes__book">
        {{ book.title }}<span v-if="book.author"> · {{ book.author }}</span>
      </p>
      <ul v-if="quotes.length" class="quotes__list">
        <li v-for="quote in quotes" :key="quote.id" class="quotes__item">
          <blockquote>{{ quote.text }}</blockquote>
          <div class="quotes__meta">
            <span v-if="quote.page">{{ t('book.page', { page: quote.page }) }}</span>
            <button type="button" class="icon-btn" @click="removeQuote(quote.id)">
              <AppIcon name="trash" />
            </button>
          </div>
        </li>
      </ul>
      <p v-else class="quotes__empty">{{ t('book.noQuotes') }}</p>
      <div class="quotes__add">
        <textarea
          ref="quoteInput"
          v-model="quoteText"
          rows="2"
          :placeholder="t('book.quotePlaceholder')"
          @input="resizeQuoteInput"
        />
        <div class="quotes__row">
          <input
            v-model.number="quotePage"
            type="number"
            min="1"
            :placeholder="t('book.pageShort')"
          />
          <button type="button" class="btn" :disabled="!quoteText.trim()" @click="saveQuote">
            <AppIcon name="plus" />
            <span>{{ t('book.add') }}</span>
          </button>
        </div>
      </div>
    </div>
  </Modal>
</template>
