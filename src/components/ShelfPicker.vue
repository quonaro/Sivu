<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { WALLPAPERS } from '../art'
import { activeCabinet, cabinetBooks, setCabinetWallpaper, store } from '../store'
import type { Cabinet } from '../types'
import AppIcon from './AppIcon.vue'
import Modal from './Modal.vue'
import WallpaperCropDialog from './WallpaperCropDialog.vue'

defineProps<{ open: boolean }>()
const emit = defineEmits<{
  close: []
  create: []
  rename: [cabinet: Cabinet]
  remove: [cabinet: Cabinet]
}>()

const { t } = useI18n()

const current = activeCabinet
const fileInput = ref<HTMLInputElement | null>(null)
const cropOpen = ref(false)
const cropSrc = ref('')

const isCustom = computed(() => current.value?.wallpaper?.startsWith('data:image/') ?? false)

function select(id: string) {
  store.activeCabinetId = id
  emit('close')
}

function setWallpaper(id?: string) {
  if (current.value) void setCabinetWallpaper(current.value.id, id)
}

function chooseOwnWallpaper() {
  fileInput.value?.click()
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file?.type.startsWith('image/')) return
  const reader = new FileReader()
  reader.onload = () => {
    if (typeof reader.result !== 'string') return
    cropSrc.value = reader.result
    cropOpen.value = true
  }
  reader.readAsDataURL(file)
}

function closeCrop() {
  cropOpen.value = false
  cropSrc.value = ''
}

function applyCrop(dataUrl: string) {
  if (current.value) void setCabinetWallpaper(current.value.id, dataUrl)
  closeCrop()
}
</script>

<template>
  <Modal :open="open" :title="t('shelf.picker')" @close="emit('close')">
    <ul class="picker__list">
      <li v-for="cabinet in store.cabinets" :key="cabinet.id" class="picker__item">
        <button
          type="button"
          class="picker__row"
          :class="{ 'picker__row--active': cabinet.id === store.activeCabinetId }"
          @click="select(cabinet.id)"
        >
          <span>{{ cabinet.name }}</span>
          <span class="picker__count">{{ cabinetBooks(cabinet.id).length }}</span>
        </button>
        <button type="button" class="icon-btn" @click="emit('rename', cabinet)">
          <AppIcon name="edit" />
        </button>
        <button
          type="button"
          class="icon-btn"
          :disabled="store.cabinets.length <= 1"
          @click="emit('remove', cabinet)"
        >
          <AppIcon name="trash" />
        </button>
      </li>
    </ul>
    <div v-if="current" class="picker__wallpapers">
      <h3>{{ t('wallpaper.title') }}</h3>
      <div class="wallpaper-row">
        <button
          type="button"
          class="wallpaper-swatch wallpaper-swatch--none"
          :class="{ 'wallpaper-swatch--active': !current.wallpaper }"
          :title="t('wallpaper.none')"
          @click="setWallpaper(undefined)"
        >
          <AppIcon name="close" />
        </button>
        <button
          type="button"
          class="wallpaper-swatch wallpaper-swatch--own"
          :title="t('wallpaper.own')"
          :aria-label="t('wallpaper.own')"
          @click="chooseOwnWallpaper"
        >
          <AppIcon name="image" />
          <span>{{ t('wallpaper.ownShort') }}</span>
        </button>
        <input
          ref="fileInput"
          class="wallpaper-input"
          type="file"
          accept="image/*"
          :aria-label="t('wallpaper.own')"
          @change="onFileChange"
        />
        <button
          v-if="isCustom && current.wallpaper"
          type="button"
          class="wallpaper-swatch wallpaper-swatch--custom wallpaper-swatch--active"
          :style="{ backgroundImage: `url(${current.wallpaper})` }"
          :title="t('wallpaper.ownApplied')"
          @click="setWallpaper(current.wallpaper)"
        />
        <button
          v-for="w in WALLPAPERS"
          :key="w.id"
          type="button"
          class="wallpaper-swatch"
          :class="{ 'wallpaper-swatch--active': current.wallpaper === w.id }"
          :style="{ backgroundImage: `url(${w.src})` }"
          :title="t(`wallpaper.${w.id}`)"
          @click="setWallpaper(w.id)"
        />
      </div>
    </div>

    <template #footer>
      <button type="button" class="btn btn--wide" @click="emit('create')">
        <AppIcon name="plus" /> {{ t('shelf.new') }}
      </button>
    </template>
  </Modal>

  <WallpaperCropDialog
    :open="cropOpen"
    :src="cropSrc"
    @close="closeCrop"
    @confirm="applyCrop"
  />
</template>
