<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  isCustomPageColor,
  normalizeCustomPageColor,
  pageCssVars,
  pageTone,
  resolvePageColor,
} from '../pageColor'
import { setPageColor } from '../store'
import { PAGE_COLORS, type Book, type PageColor } from '../types'
import AppIcon from './AppIcon.vue'
import Modal from './Modal.vue'

const props = defineProps<{
  open: boolean
  book: Book | null
}>()

const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const selected = computed(() => resolvePageColor(props.book?.pageColor))
const customSelected = computed(() => isCustomPageColor(props.book?.pageColor))
// Start the native color input from the book's custom color, or from the
// current preset's base tone so the preview does not jump to an unrelated hue.
const customColor = computed(() => {
  const current = props.book?.pageColor
  return normalizeCustomPageColor(current) ?? pageTone(resolvePageColor(current)).base
})

async function pick(color: PageColor) {
  if (!props.book) return
  await setPageColor(props.book.id, color)
  emit('close')
}

function pickCustom(event: Event) {
  const color = normalizeCustomPageColor((event.target as HTMLInputElement).value)
  if (color) void pick(color)
}
</script>

<template>
  <Modal :open="open && !!book" :title="t('book.pageColor')" @close="emit('close')">
    <div v-if="book" class="book-pages">
      <p class="book-pages__book">{{ book.title }}</p>
      <div class="book-pages__options" role="group" :aria-label="t('book.pageColor')">
        <button
          v-for="color in PAGE_COLORS"
          :key="color"
          type="button"
          class="book-pages__option"
          :class="{ selected: selected === color }"
          :aria-pressed="selected === color"
          @click="pick(color)"
        >
          <span class="book-pages__swatch" :style="pageCssVars(color)" aria-hidden="true" />
          <span class="book-pages__copy">
            <span class="book-pages__name">{{ t(`book.pageColors.${color}.title`) }}</span>
            <span class="book-pages__description">
              {{ t(`book.pageColors.${color}.hint`) }}
            </span>
          </span>
          <span v-if="selected === color" class="book-pages__check" aria-hidden="true">
            <AppIcon name="check" />
          </span>
        </button>
        <label
          class="book-pages__option book-pages__option--custom"
          :class="{ selected: customSelected }"
          :style="pageCssVars(customColor)"
        >
          <span class="book-pages__swatch" aria-hidden="true" />
          <span class="book-pages__copy">
            <span class="book-pages__name">{{ t('book.pageColors.custom.title') }}</span>
            <span class="book-pages__hex">{{ customColor }}</span>
          </span>
          <span v-if="customSelected" class="book-pages__check" aria-hidden="true">
            <AppIcon name="check" />
          </span>
          <input
            type="color"
            class="book-pages__input"
            :value="customColor"
            :aria-label="t('book.pageColors.custom.title')"
            @input="pickCustom"
          />
        </label>
      </div>
    </div>
  </Modal>
</template>

<style scoped>
.book-pages__book {
  margin: -4px 0 12px;
  overflow: hidden;
  color: var(--ink-soft);
  font-family: var(--font-ui);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.book-pages__options {
  display: grid;
  gap: 8px;
}

.book-pages__option {
  display: flex;
  align-items: center;
  gap: 13px;
  width: 100%;
  min-height: 64px;
  padding: 8px 12px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--white);
  color: var(--ink);
  text-align: left;
  transition:
    border-color 0.16s ease,
    box-shadow 0.16s ease;
}

.book-pages__option.selected {
  border-color: var(--wine);
  box-shadow: 0 0 0 1px var(--wine);
}

.book-pages__swatch {
  flex: 0 0 40px;
  width: 40px;
  height: 44px;
  border: 1px solid rgb(30 27 24 / 22%);
  border-radius: 5px;
  background:
    linear-gradient(
      180deg,
      rgb(255 255 255 / 12%) 0%,
      transparent 38%,
      var(--page-shade, rgb(74 52 25 / 22%)) 100%
    ),
    linear-gradient(
      90deg,
      var(--page-dark, #e5d7ba) 0%,
      var(--page-light, #ecdfc8) 30%,
      var(--page-mid, #dccdae) 68%,
      var(--page-edge, #cbbd9f) 100%
    );
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 12%);
}

.book-pages__copy {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 3px;
}

.book-pages__name {
  font-family: var(--font-ui);
  font-size: 14px;
  font-weight: 600;
}

.book-pages__description,
.book-pages__hex {
  color: var(--ink-soft);
  font-family: var(--font-ui);
  font-size: 12px;
}

.book-pages__option--custom {
  position: relative;
  cursor: pointer;
}

.book-pages__input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}

.book-pages__check {
  display: grid;
  place-items: center;
  flex: 0 0 22px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--wine);
  color: var(--color-accent-fg);
}

.book-pages__check .icon {
  width: 14px;
  height: 14px;
}

@media (hover: hover) {
  .book-pages__option:hover {
    border-color: color-mix(in srgb, var(--wine) 45%, var(--line));
  }
}
</style>
