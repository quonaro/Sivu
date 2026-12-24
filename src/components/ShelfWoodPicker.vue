<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { setShelfWood } from '../store'
import type { Shelf, ShelfWood } from '../types'
import {
  isCustomShelfWood,
  normalizeCustomWood,
  resolveShelfWood,
  SHELF_WOODS,
  shelfWoodStyle,
} from '../wood'
import AppIcon from './AppIcon.vue'
import Modal from './Modal.vue'

const props = defineProps<{
  open: boolean
  shelf: Shelf | null
}>()

const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const selected = computed(() => resolveShelfWood(props.shelf?.wood).id)
const customSelected = computed(() => isCustomShelfWood(props.shelf?.wood))
// Start the native picker from the shelf's current custom color, or from the
// middle tone of its preset so the preview does not jump to an unrelated hue.
const customColor = computed(() => {
  const current = props.shelf?.wood
  return normalizeCustomWood(current) ?? resolveShelfWood(current).vars['--plank-wood-mid']
})

function pick(wood: ShelfWood) {
  if (props.shelf) void setShelfWood(props.shelf.id, wood)
}

function pickCustom(event: Event) {
  const color = normalizeCustomWood((event.target as HTMLInputElement).value)
  if (color) pick(color)
}
</script>

<template>
  <Modal :open="open" :title="t('wood.title')" @close="emit('close')">
    <p class="wood__hint">{{ t('wood.hint') }}</p>
    <div class="wood-grid" role="listbox" :aria-label="t('wood.title')">
      <button
        v-for="wood in SHELF_WOODS"
        :key="wood.id"
        type="button"
        class="wood-card"
        :class="{ 'wood-card--active': selected === wood.id }"
        role="option"
        :aria-selected="selected === wood.id"
        :style="shelfWoodStyle(wood.id)"
        @click="pick(wood.id)"
      >
        <span class="wood-card__sample" aria-hidden="true" />
        <span class="wood-card__name">{{ t(`wood.${wood.id}`) }}</span>
        <span v-if="selected === wood.id" class="wood-card__check" aria-hidden="true">
          <AppIcon name="check" />
        </span>
      </button>
      <label
        class="wood-card wood-card--custom"
        :class="{ 'wood-card--active': customSelected }"
        :style="shelfWoodStyle(customColor)"
      >
        <span class="wood-card__sample" aria-hidden="true" />
        <span class="wood-card__custom-meta">
          <span class="wood-card__name">{{ t('wood.custom') }}</span>
          <span class="wood-card__hex">{{ customColor }}</span>
        </span>
        <span v-if="customSelected" class="wood-card__check" aria-hidden="true">
          <AppIcon name="check" />
        </span>
        <input
          type="color"
          class="wood-card__input"
          :value="customColor"
          :aria-label="t('wood.custom')"
          @input="pickCustom"
        />
      </label>
    </div>
    <template #footer>
      <button type="button" class="btn btn--wide" @click="emit('close')">
        {{ t('wood.done') }}
      </button>
    </template>
  </Modal>
</template>
