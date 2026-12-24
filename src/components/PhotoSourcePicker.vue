<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import AppIcon from './AppIcon.vue'
import Modal from './Modal.vue'

defineProps<{ open: boolean }>()

const emit = defineEmits<{
  close: []
  pick: [source: 'camera' | 'file']
}>()

const { t } = useI18n()
</script>

<template>
  <Modal :open="open" :title="t('photoSource.title')" @close="emit('close')">
    <div class="photo-source" role="group" :aria-label="t('photoSource.title')">
      <button
        type="button"
        class="photo-source__option"
        data-source="camera"
        @click="emit('pick', 'camera')"
      >
        <span class="photo-source__icon" aria-hidden="true">
          <AppIcon name="camera" />
        </span>
        <span class="photo-source__copy">
          <span class="photo-source__name">{{ t('photoSource.camera') }}</span>
          <span class="photo-source__hint">{{ t('photoSource.cameraHint') }}</span>
        </span>
      </button>
      <button
        type="button"
        class="photo-source__option"
        data-source="file"
        @click="emit('pick', 'file')"
      >
        <span class="photo-source__icon" aria-hidden="true">
          <AppIcon name="image" />
        </span>
        <span class="photo-source__copy">
          <span class="photo-source__name">{{ t('photoSource.file') }}</span>
          <span class="photo-source__hint">{{ t('photoSource.fileHint') }}</span>
        </span>
      </button>
    </div>
  </Modal>
</template>

<style scoped>
.photo-source {
  display: grid;
  gap: 8px;
}

.photo-source__option {
  display: flex;
  align-items: center;
  gap: 13px;
  width: 100%;
  min-height: 68px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--white);
  color: var(--ink);
  text-align: left;
  transition:
    border-color 0.16s ease,
    box-shadow 0.16s ease;
}

.photo-source__option:active {
  border-color: var(--wine);
  box-shadow: 0 0 0 1px var(--wine);
}

.photo-source__icon {
  display: grid;
  place-items: center;
  flex: 0 0 42px;
  width: 42px;
  height: 42px;
  border-radius: 12px;
  background: var(--paper-deep);
  color: var(--wine);
}

.photo-source__icon .icon {
  width: 22px;
  height: 22px;
}

.photo-source__copy {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 3px;
}

.photo-source__name {
  font-family: var(--font-ui);
  font-size: 14px;
  font-weight: 600;
}

.photo-source__hint {
  color: var(--ink-soft);
  font-family: var(--font-ui);
  font-size: 12px;
}

@media (hover: hover) {
  .photo-source__option:hover {
    border-color: color-mix(in srgb, var(--wine) 45%, var(--line));
  }
}
</style>
