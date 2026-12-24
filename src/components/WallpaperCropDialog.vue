<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  CROP_ASPECT,
  clampCrop,
  displayRect,
  MAX_ZOOM,
  MIN_ZOOM,
  sourceRect,
  wallpaperDataUrl,
  type CropState,
  type Size,
} from '../wallpaper'
import Modal from './Modal.vue'

const props = defineProps<{
  open: boolean
  src: string
}>()

const emit = defineEmits<{
  close: []
  confirm: [dataUrl: string]
}>()

const { t } = useI18n()

const PREVIEW_WIDTH = 84
const PREVIEW_HEIGHT = PREVIEW_WIDTH / CROP_ASPECT

const frameEl = ref<HTMLElement | null>(null)
const imgEl = ref<HTMLImageElement | null>(null)
const image = reactive<Size>({ width: 0, height: 0 })
const frame = reactive<Size>({ width: 0, height: 0 })
const crop = reactive<CropState>({ zoom: 1, x: 0, y: 0 })
const loaded = ref(false)
const failed = ref(false)

let resizeObserver: ResizeObserver | null = null

function reclamp(): void {
  Object.assign(crop, clampCrop(crop, frame, image))
}

function measureFrame(): void {
  const el = frameEl.value
  if (!el) return
  const width = el.getBoundingClientRect().width || el.clientWidth
  if (!(width > 0)) return
  frame.width = width
  frame.height = width / CROP_ASPECT
  if (loaded.value) reclamp()
}

function observeFrame(): void {
  measureFrame()
  if (typeof ResizeObserver === 'undefined' || !frameEl.value) return
  resizeObserver = new ResizeObserver(measureFrame)
  resizeObserver.observe(frameEl.value)
}

watch(
  [() => props.open, () => props.src],
  async ([open]) => {
    resizeObserver?.disconnect()
    resizeObserver = null
    if (!open) return
    loaded.value = false
    failed.value = false
    image.width = 0
    image.height = 0
    crop.zoom = 1
    crop.x = 0
    crop.y = 0
    await nextTick()
    if (!props.open) return
    observeFrame()
    const el = imgEl.value
    if (el?.complete && el.naturalWidth > 0) onImageLoad()
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
})

function onImageLoad(): void {
  const el = imgEl.value
  if (!el) return
  const width = el.naturalWidth || el.width
  const height = el.naturalHeight || el.height
  if (!(width > 0 && height > 0)) return
  image.width = width
  image.height = height
  loaded.value = true
  failed.value = false
  measureFrame()
  reclamp()
}

function onImageError(): void {
  loaded.value = false
  failed.value = true
}

const displayStyle = computed(() => {
  if (!loaded.value || !(frame.width > 0)) return { opacity: 0 }
  const rect = displayRect(crop, frame, image)
  return {
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    left: `${rect.left}px`,
    top: `${rect.top}px`,
  }
})

const previewStyle = computed(() => {
  if (!loaded.value || !(frame.width > 0)) return {}
  const source = sourceRect(crop, frame, image)
  const scale = PREVIEW_WIDTH / source.width
  return {
    backgroundImage: `url(${props.src})`,
    backgroundSize: `${image.width * scale}px ${image.height * scale}px`,
    backgroundPosition: `${-source.x * scale}px ${-source.y * scale}px`,
  }
})

// One finger/mouse drags the image; two fingers pinch to zoom around the frame
// center; the slider and mouse wheel mirror the same zoom value.
const pointers = new Map<number, { x: number; y: number }>()
let dragStart: { id: number; x: number; y: number; originX: number; originY: number } | null = null
let pinchStart: { distance: number; zoom: number } | null = null

function pointerDistance(): number {
  const [a, b] = [...pointers.values()]
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
}

function onPointerDown(event: PointerEvent): void {
  if (!loaded.value) return
  if (event.currentTarget instanceof HTMLElement) {
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  if (pointers.size === 1) {
    dragStart = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      originX: crop.x,
      originY: crop.y,
    }
    pinchStart = null
  } else if (pointers.size === 2) {
    pinchStart = { distance: Math.max(1, pointerDistance()), zoom: crop.zoom }
    dragStart = null
  }
}

function onPointerMove(event: PointerEvent): void {
  if (!pointers.has(event.pointerId)) return
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  if (pointers.size >= 2 && pinchStart) {
    crop.zoom = pinchStart.zoom * (Math.max(1, pointerDistance()) / pinchStart.distance)
    reclamp()
    return
  }
  if (dragStart && dragStart.id === event.pointerId) {
    crop.x = dragStart.originX + (event.clientX - dragStart.x)
    crop.y = dragStart.originY + (event.clientY - dragStart.y)
    reclamp()
  }
}

function onPointerEnd(event: PointerEvent): void {
  pointers.delete(event.pointerId)
  if (pointers.size === 0) {
    dragStart = null
    pinchStart = null
    return
  }
  if (pointers.size === 1) {
    const [id, point] = [...pointers.entries()][0]
    dragStart = { id, x: point.x, y: point.y, originX: crop.x, originY: crop.y }
    pinchStart = null
  }
}

function setZoom(zoom: number): void {
  crop.zoom = zoom
  reclamp()
}

function onZoomInput(event: Event): void {
  setZoom(Number((event.target as HTMLInputElement).value))
}

function onWheel(event: WheelEvent): void {
  if (!loaded.value) return
  setZoom(crop.zoom * (event.deltaY < 0 ? 1.08 : 0.92))
}

function confirm(): void {
  const el = imgEl.value
  if (!loaded.value || !el) return
  const dataUrl = wallpaperDataUrl(el, image, crop, frame)
  if (dataUrl) emit('confirm', dataUrl)
}
</script>

<template>
  <Modal :open="open" :title="t('wallpaper.cropTitle')" class="wallpaper-crop" @close="emit('close')">
    <div class="wallpaper-crop__body">
      <div
        ref="frameEl"
        class="wallpaper-crop__frame"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerEnd"
        @pointercancel="onPointerEnd"
        @wheel.prevent="onWheel"
      >
        <img
          ref="imgEl"
          class="wallpaper-crop__image"
          :src="src"
          alt=""
          draggable="false"
          :style="displayStyle"
          @load="onImageLoad"
          @error="onImageError"
        />
        <p v-if="failed" class="wallpaper-crop__error" role="alert">
          {{ t('wallpaper.loadFailed') }}
        </p>
      </div>
      <div class="wallpaper-crop__side">
        <p class="wallpaper-crop__label">{{ t('wallpaper.preview') }}</p>
        <div
          class="wallpaper-crop__preview"
          :style="{ width: `${PREVIEW_WIDTH}px`, height: `${PREVIEW_HEIGHT}px` }"
        >
          <div class="wallpaper-crop__preview-bg" :style="previewStyle" />
          <div class="wallpaper-crop__preview-wash" />
          <span class="wallpaper-crop__preview-name">{{ t('wallpaper.previewCabinet') }}</span>
        </div>
      </div>
    </div>
    <label class="wallpaper-crop__zoom">
      <span>{{ t('wallpaper.zoom') }}</span>
      <input
        type="range"
        :min="MIN_ZOOM"
        :max="MAX_ZOOM"
        step="0.01"
        :value="crop.zoom"
        :disabled="!loaded"
        @input="onZoomInput"
      />
    </label>
    <p class="wallpaper-crop__hint">{{ t('wallpaper.cropHint') }}</p>
    <template #footer>
      <button type="button" class="btn btn--ghost" @click="emit('close')">
        {{ t('wallpaper.cancel') }}
      </button>
      <button type="button" class="btn" :disabled="!loaded" @click="confirm">
        {{ t('wallpaper.apply') }}
      </button>
    </template>
  </Modal>
</template>
