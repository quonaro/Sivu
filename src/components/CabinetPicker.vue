<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { wallpaperSource } from '../art'
import { cabinetBooks, moveBookToCabinet, shelfById, store } from '../store'
import type { Book, Cabinet } from '../types'
import AppIcon from './AppIcon.vue'
import Modal from './Modal.vue'

const props = defineProps<{
  open: boolean
  book: Book | null
}>()

const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()

const selectedId = computed(() => {
  const item = store.items.find((i) => i.bookId === props.book?.id)
  return item ? (shelfById(item.shelfId)?.cabinetId ?? '') : ''
})

function wallpaperLabel(cabinet: Cabinet): string {
  if (!cabinet.wallpaper) return t('wallpaper.none')
  if (cabinet.wallpaper.startsWith('data:image/')) return t('wallpaper.ownApplied')
  const key = `wallpaper.${cabinet.wallpaper}`
  const label = t(key)
  return label === key ? t('wallpaper.none') : label
}

const options = computed(() =>
  store.cabinets.map((cabinet) => ({
    cabinet,
    wallpaper: wallpaperSource(cabinet.wallpaper),
    wallpaperLabel: wallpaperLabel(cabinet),
    count: cabinetBooks(cabinet.id).length,
  })),
)

async function pick(cabinetId: string) {
  if (!props.book) return
  const moved = await moveBookToCabinet(props.book.id, cabinetId)
  if (moved) emit('close')
}
</script>

<template>
  <Modal :open="open && !!book" :title="t('book.shelf')" @close="emit('close')">
    <div v-if="book" class="cabinet-picker">
      <p class="cabinet-picker__book">{{ book.title }}</p>
      <div class="cabinet-picker__options" role="group" :aria-label="t('book.shelf')">
        <button
          v-for="option in options"
          :key="option.cabinet.id"
          type="button"
          class="cabinet-picker__option"
          :class="{ selected: selectedId === option.cabinet.id }"
          :aria-pressed="selectedId === option.cabinet.id"
          @click="pick(option.cabinet.id)"
        >
          <span
            class="cabinet-picker__swatch"
            :class="{ 'cabinet-picker__swatch--none': !option.wallpaper }"
            :style="
              option.wallpaper ? { backgroundImage: `url(${option.wallpaper})` } : undefined
            "
            aria-hidden="true"
          >
            <AppIcon v-if="!option.wallpaper" name="image" />
          </span>
          <span class="cabinet-picker__copy">
            <span class="cabinet-picker__name">{{ option.cabinet.name }}</span>
            <span class="cabinet-picker__description">
              {{ option.wallpaperLabel }} · {{ option.count }} {{ t('shelf.books', option.count) }}
            </span>
          </span>
          <span
            v-if="selectedId === option.cabinet.id"
            class="cabinet-picker__check"
            aria-hidden="true"
          >
            <AppIcon name="check" />
          </span>
        </button>
      </div>
    </div>
  </Modal>
</template>

<style scoped>
.cabinet-picker__book {
  margin: -4px 0 12px;
  overflow: hidden;
  color: var(--ink-soft);
  font-family: var(--font-ui);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cabinet-picker__options {
  display: grid;
  gap: 8px;
}

.cabinet-picker__option {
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

.cabinet-picker__option.selected {
  border-color: var(--wine);
  box-shadow: 0 0 0 1px var(--wine);
}

.cabinet-picker__swatch {
  display: grid;
  place-items: center;
  flex: 0 0 44px;
  width: 44px;
  height: 50px;
  overflow: hidden;
  border: 1px solid rgb(30 27 24 / 18%);
  border-radius: 8px;
  background-color: var(--paper-deep);
  background-position: center;
  background-size: cover;
  box-shadow: 0 2px 4px rgb(0 0 0 / 12%);
}

.cabinet-picker__swatch--none {
  color: var(--ink-soft);
}

.cabinet-picker__swatch .icon {
  width: 20px;
  height: 20px;
}

.cabinet-picker__copy {
  display: grid;
  flex: 1;
  gap: 3px;
  min-width: 0;
}

.cabinet-picker__name {
  font-family: var(--font-ui);
  font-size: 14px;
  font-weight: 600;
}

.cabinet-picker__description {
  color: var(--ink-soft);
  font-family: var(--font-ui);
  font-size: 12px;
}

.cabinet-picker__check {
  display: grid;
  place-items: center;
  flex: 0 0 22px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--wine);
  color: var(--color-accent-fg);
}

.cabinet-picker__check .icon {
  width: 14px;
  height: 14px;
}

@media (hover: hover) {
  .cabinet-picker__option:hover {
    border-color: color-mix(in srgb, var(--wine) 45%, var(--line));
  }
}
</style>
