<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { IconName } from '../icons'
import type { PhotoSide } from '../types'
import AppIcon from './AppIcon.vue'

defineProps<{ side: PhotoSide }>()
const emit = defineEmits<{ choose: [side: PhotoSide] }>()
const { t } = useI18n()

const SIDES: Array<{ side: PhotoSide; icon: IconName }> = [
  { side: 'spine', icon: 'book-spine' },
  { side: 'front', icon: 'book-front' },
  { side: 'back', icon: 'book-back' },
]
</script>

<template>
  <div class="scan__kinds" role="group" :aria-label="t('scan.scanWhat')">
    <button
      v-for="item in SIDES"
      :key="item.side"
      type="button"
      class="scan__kind"
      :class="{ 'scan__kind--active': side === item.side }"
      :data-side="item.side"
      :aria-pressed="side === item.side"
      @click="emit('choose', item.side)"
    >
      <AppIcon :name="item.icon" />
      <span>{{ t(`scan.side.${item.side}`) }}</span>
    </button>
  </div>
</template>
