<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { Quad } from '../warp'
import AppIcon from './AppIcon.vue'

const { t } = useI18n()

defineProps<{
  photo: string
  corners: Quad
  refining: boolean
  polygonPoints: string
  overlayPath: string
  cropValid: boolean
}>()

const emit = defineEmits<{
  close: []
  confirm: []
  'handle-down': [event: PointerEvent, index: number]
}>()
</script>

<template>
  <div class="crop">
    <button type="button" class="crop__close" :aria-label="t('scan.cancel')" @click="emit('close')">
      <AppIcon name="close" />
    </button>
    <div class="crop__stage">
      <img class="crop__img" :src="photo" alt="" />
      <svg class="crop__overlay" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
        <path :d="overlayPath" fill="rgb(0 0 0 / 55%)" fill-rule="evenodd" />
        <polygon
          :points="polygonPoints"
          fill="none"
          stroke="#f5c84b"
          stroke-width="1.5"
          vector-effect="non-scaling-stroke"
        />
      </svg>
      <button
        v-for="(corner, index) in corners"
        :key="index"
        type="button"
        class="crop__handle"
        :style="{ left: `${corner.x * 100}%`, top: `${corner.y * 100}%` }"
        @pointerdown="emit('handle-down', $event, index)"
      />
      <div v-if="refining" class="crop__status" role="status">
        <span class="crop__spinner" />
        {{ t('scan.detecting') }}
      </div>
    </div>
    <button
      type="button"
      class="crop__confirm"
      :disabled="!cropValid"
      :aria-label="t('scan.done')"
      @click="emit('confirm')"
    >
      <AppIcon name="check" />
    </button>
  </div>
</template>
