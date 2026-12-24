<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { resolveCoverTexture } from '../material'
import { setCoverTexture } from '../store'
import { COVER_TEXTURES, type Book, type CoverTexture } from '../types'
import AppIcon from './AppIcon.vue'
import Modal from './Modal.vue'

const props = defineProps<{
  open: boolean
  book: Book | null
}>()

const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const selected = computed(() => resolveCoverTexture(props.book?.coverTexture))

async function pick(texture: CoverTexture) {
  if (!props.book) return
  await setCoverTexture(props.book.id, texture)
  emit('close')
}
</script>

<template>
  <Modal :open="open && !!book" :title="t('book.material')" @close="emit('close')">
    <div v-if="book" class="book-material">
      <p class="book-material__book">{{ book.title }}</p>
      <div class="book-material__options" role="group" :aria-label="t('book.material')">
        <button
          v-for="texture in COVER_TEXTURES"
          :key="texture"
          type="button"
          class="book-material__option"
          :class="{ selected: selected === texture }"
          :aria-pressed="selected === texture"
          @click="pick(texture)"
        >
          <span
            class="book-material__swatch"
            :class="`book-material__swatch--${texture}`"
            aria-hidden="true"
          />
          <span class="book-material__copy">
            <span class="book-material__name">{{ t(`book.materials.${texture}.title`) }}</span>
            <span class="book-material__description">
              {{ t(`book.materials.${texture}.hint`) }}
            </span>
          </span>
          <span v-if="selected === texture" class="book-material__check" aria-hidden="true">
            <AppIcon name="check" />
          </span>
        </button>
      </div>
    </div>
  </Modal>
</template>

<style scoped>
.book-material__book {
  margin: -4px 0 12px;
  overflow: hidden;
  color: var(--ink-soft);
  font-family: var(--font-ui);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.book-material__options {
  display: grid;
  gap: 8px;
}

.book-material__option {
  display: flex;
  align-items: center;
  gap: 13px;
  width: 100%;
  min-height: 72px;
  padding: 9px 12px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--white);
  color: var(--ink);
  text-align: left;
  transition:
    border-color 0.16s ease,
    box-shadow 0.16s ease;
}

.book-material__option.selected {
  border-color: var(--wine);
  box-shadow: 0 0 0 1px var(--wine);
}

.book-material__swatch {
  flex: 0 0 40px;
  width: 40px;
  height: 50px;
  border: 1px solid rgb(30 27 24 / 18%);
  border-radius: 5px;
  background-color: #b7a98e;
  box-shadow: 0 2px 4px rgb(0 0 0 / 12%);
}

.book-material__swatch--smooth {
  background-color: #718792;
}

.book-material__swatch--comic {
  background-color: #dfb77e;
  background-image: radial-gradient(rgb(32 28 24 / 62%) 1px, transparent 1.25px);
  background-size: 5px 5px;
}

.book-material__swatch--paper {
  background-image:
    repeating-linear-gradient(12deg, rgb(255 255 255 / 12%) 0 1px, transparent 1px 4px),
    repeating-linear-gradient(103deg, rgb(48 39 30 / 8%) 0 1px, transparent 1px 5px);
}

.book-material__copy {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 3px;
}

.book-material__name {
  font-family: var(--font-ui);
  font-size: 14px;
  font-weight: 600;
}

.book-material__description {
  color: var(--ink-soft);
  font-family: var(--font-ui);
  font-size: 12px;
}

.book-material__check {
  display: grid;
  place-items: center;
  flex: 0 0 22px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--wine);
  color: var(--color-accent-fg);
}

.book-material__check .icon {
  width: 14px;
  height: 14px;
}

@media (hover: hover) {
  .book-material__option:hover {
    border-color: color-mix(in srgb, var(--wine) 45%, var(--line));
  }
}
</style>
