<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { store } from '../store'
import { detectForPhoto } from '../scanCropDetect'
import { restoreThemeBars, syncCropBars } from '../theme'
import { FULL_PHOTO_QUAD, usePhotoCrop } from '../usePhotoCrop'
import Modal from './Modal.vue'
import ScanCropStage from './ScanCropStage.vue'

const props = defineProps<{
  open: boolean
  photo: string
}>()

const emit = defineEmits<{
  close: []
  confirm: [dataUrl: string]
}>()

const { t } = useI18n()
const {
  corners,
  refining,
  polygonPoints,
  overlayPath,
  cropValid,
  reset,
  abort,
  refine,
  cropPhoto,
  onHandleDown,
} = usePhotoCrop(() => store.settings.detectModel, FULL_PHOTO_QUAD, detectForPhoto)

let token = 0
let cropOpen = false

// The crop editor fills the screen with its own dark background, independent
// of the app theme, so the system bars need light icons while it is open and
// the active theme's bars back once it closes (or the view unmounts).
function applyBars(open: boolean): void {
  if (open) syncCropBars()
  else restoreThemeBars()
}

function reassertBars(): void {
  if (cropOpen) syncCropBars()
}

watch(
  () => props.open,
  (open) => {
    if (open === cropOpen) return
    cropOpen = open
    if (open) window.addEventListener('resize', reassertBars)
    else window.removeEventListener('resize', reassertBars)
    applyBars(open)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  window.removeEventListener('resize', reassertBars)
  if (cropOpen) {
    cropOpen = false
    restoreThemeBars()
  }
})

// A picked cover/spine photo is refined by the same ONNX model as scanning;
// detections landed after closing or switching photos are dropped.
watch(
  [() => props.open, () => props.photo],
  async ([open, photo]) => {
    const current = ++token
    abort()
    if (!open || !photo) return
    reset(FULL_PHOTO_QUAD)
    const img = new Image()
    img.src = photo
    await img.decode().catch(() => undefined)
    if (current !== token || !props.open || !img.naturalWidth || !img.naturalHeight) return
    void refine(img, img.naturalWidth, img.naturalHeight)
  },
  { immediate: true },
)

async function confirm() {
  const result = await cropPhoto(props.photo)
  if (result) emit('confirm', result.dataUrl)
}
</script>

<template>
  <Modal :open="open" class="crop-modal" :label="t('scan.cropTitle')" @close="emit('close')">
    <ScanCropStage
      v-if="open && photo"
      :photo="photo"
      :corners="corners"
      :refining="refining"
      :polygon-points="polygonPoints"
      :overlay-path="overlayPath"
      :crop-valid="cropValid"
      @close="emit('close')"
      @confirm="confirm"
      @handle-down="onHandleDown"
    />
  </Modal>
</template>
