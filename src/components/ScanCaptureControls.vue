<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import AppIcon from './AppIcon.vue'

const props = withDefaults(defineProps<{ canShoot: boolean; showFind?: boolean }>(), {
  showFind: true,
})

const emit = defineEmits<{
  gallery: []
  capture: []
  find: []
}>()

const { t } = useI18n()
</script>

<template>
  <div class="scan__controls">
    <button type="button" class="scan__side" @click="emit('gallery')">
      <AppIcon name="image" />
      <span>{{ t('scan.gallery') }}</span>
    </button>
    <button
      type="button"
      class="scan__shutter"
      :disabled="!canShoot"
      :aria-label="t('scan.shutter')"
      @click="emit('capture')"
    />
    <button
      v-if="props.showFind"
      type="button"
      class="scan__side scan__side--right"
      @click="emit('find')"
    >
      <AppIcon name="search" />
      <span>{{ t('scan.find') }}</span>
    </button>
  </div>
</template>
