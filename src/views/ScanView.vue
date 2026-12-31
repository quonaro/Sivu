<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { bookById, store, updateBook } from '../store'
import { appliedThemeMode, restoreThemeBars, syncScanBars } from '../theme'
import { bookSizeFromSpine } from '../bookSize'
import { openCamera, waitForLiveFrames, watchTrackEnd, type CameraErrorReason } from '../camera'
import { tapFeedback } from '../haptics'
import { detectBook, type Rect, toGray } from '../engine/detect'
import { RectTracker, toStageRect } from '../detection'
import { decodeImage, readFileAsDataURL } from '../imageFile'
import { detectForPhoto } from '../scanCropDetect'
import { useScanLookup } from '../useScanLookup'
import { preloadDetector } from '../ocr'
import { preloadRestore } from '../restore'
import { alignReplacement, enhancePhoto } from '../scanPhotos'
import { AIM_QUAD, COVER_AIM_QUAD, usePhotoCrop } from '../usePhotoCrop'
import type { PhotoSide } from '../types'
import { quadBounds, type Quad } from '../warp'
import AppIcon from '../components/AppIcon.vue'
import Book3D from '../components/Book3D.vue'
import ScanCaptureControls from '../components/ScanCaptureControls.vue'
import ScanConfirmPanel from '../components/ScanConfirmPanel.vue'
import ScanCropStage from '../components/ScanCropStage.vue'
import ScanSearchPanel from '../components/ScanSearchPanel.vue'
import ScanSidePicker from '../components/ScanSidePicker.vue'
import Modal from '../components/Modal.vue'

const { t } = useI18n()

type Step = 'capture' | 'crop' | 'confirm'

const step = ref<Step>('capture')
// Search is a modal over the current step; searchFrom remembers where it was
// opened so cancelling returns to the same capture/confirm state.
const searchOpen = ref(false)
const searchFrom = ref<'capture' | 'confirm'>('capture')
const video = ref<HTMLVideoElement | null>(null)
const stage = ref<HTMLElement | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const stream = ref<MediaStream | null>(null)
const cameraError = ref<CameraErrorReason | null>(null)
// The stream is attached and playing: the preview is visible. A static
// placeholder can still show for a moment, so live frames are tracked
// separately and only they unlock detection and the shutter.
const videoReady = ref(false)
const cameraLive = ref(false)
// True while the cover-restoration model is running on a freshly cropped cover.
const restoring = ref(false)

const photo = ref('')
const cropped = ref('')
// True while the user is re-shooting the spine from the confirm screen; the
// form, covers and old spine stay intact until the new crop is confirmed.
const editingSpine = ref(false)
// Front/back cover photo being re-shot with the live scanner from confirm.
const editingCoverScan = ref<'front' | 'back' | null>(null)
// Photo of an existing book opened from its detail sheet: capture → crop →
// update the book row and reopen the sheet, without touching the add form.
const photoEdit = computed(() => store.photoEdit)
// Side being scanned in the add-book flow; re-shooting an existing book photo
// fixes the target side instead (front/back/spine from the sheet or confirm).
const scanSide = ref<PhotoSide>('spine')
const activeSide = computed<PhotoSide>(() => {
  if (photoEdit.value) return photoEdit.value.side
  if (editingCoverScan.value) return editingCoverScan.value
  return editingSpine.value ? 'spine' : scanSide.value
})
const canChooseSide = computed(
  () => !photoEdit.value && !editingCoverScan.value && !editingSpine.value,
)
const captureHint = computed(() =>
  activeSide.value === 'spine'
    ? t('scan.hint')
    : activeSide.value === 'front'
      ? t('scan.hintCover')
      : t('scan.hintBack'),
)
const canFind = computed(() => !photoEdit.value && !editingCoverScan.value && !editingSpine.value)

const {
  form,
  status,
  results,
  lookupMessage,
  formError,
  spineSize,
  bookSize,
  coverUrl,
  coverBack,
  canSave,
  setCoverPhoto,
  autoLookup,
  pick,
  saveBook,
  reset,
  cancelAuto,
} = useScanLookup()

// Crop editor state shared with cover/spine replacement from the library.
const {
  corners,
  refining,
  polygonPoints,
  overlayPath,
  cropValid,
  reset: resetCrop,
  abort: abortCrop,
  setCrop,
  refine: refineCrop,
  cropPhoto,
  onHandleDown,
} = usePhotoCrop(() => store.settings.detectModel, AIM_QUAD, detectForPhoto)

function sideQuad(side: PhotoSide): Quad {
  return side === 'spine' ? AIM_QUAD : COVER_AIM_QUAD
}

function chooseScanSide(side: PhotoSide) {
  if (scanSide.value === side) return
  tapFeedback()
  scanSide.value = side
  // A gallery photo is already in the crop editor: re-aim the quad for the
  // newly chosen side there instead of touching the live tracker.
  if (step.value === 'crop') {
    void aimCrop(side)
    return
  }
  tracker.reset()
  if (videoReady.value) detectOnce()
}

// --- camera ----------------------------------------------------------------

let unwatchTrack: (() => void) | null = null
let frameCanvas: HTMLCanvasElement | null = null

function sampleVideoFrame(): Uint8ClampedArray | null {
  const el = video.value
  if (!el?.videoWidth) return null
  frameCanvas ??= document.createElement('canvas')
  frameCanvas.width = 32
  frameCanvas.height = 32
  const ctx = frameCanvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(el, 0, 0, 32, 32)
  return ctx.getImageData(0, 0, 32, 32).data
}

let detectorWarm = false
let restoreWarm = false

// Start loading the models only after the camera screen has painted (or the
// camera failed and the gallery path is the only one left). On Android their
// WASM work runs in ORT's proxy worker / the restore worker, but warming them
// while the screen is still appearing still competes for CPU and storage I/O.
function warmDetector() {
  if (detectorWarm) return
  detectorWarm = true
  void preloadDetector(store.settings.detectModel)
}

// Restore is only needed after the shutter and crop, so it waits for the live
// preview instead of competing with camera start-up.
function warmRestore() {
  if (restoreWarm) return
  restoreWarm = true
  void preloadRestore()
}

async function startCamera() {
  stopCamera()
  cameraError.value = null
  const result = await openCamera()
  if (!result.ok) {
    cameraError.value = result.reason
    warmDetector()
    warmRestore()
    return
  }
  // Left the capture step while the camera was warming up: release it.
  if (step.value !== 'capture') {
    for (const track of result.stream.getTracks()) track.stop()
    return
  }
  stream.value = result.stream
  // A dead track would otherwise leave a frozen last frame in the preview.
  unwatchTrack = watchTrackEnd(result.stream, () => {
    cameraError.value = 'failed'
  })
  if (video.value) {
    video.value.srcObject = result.stream
    // Muted video is allowed to autoplay; a rejected play() still leaves the
    // preview visible, so it must not be reported as a camera error.
    await video.value.play().catch(() => undefined)
  }
  if (step.value !== 'capture' || stream.value !== result.stream) return
  // Show the preview as soon as the stream plays instead of blocking it on
  // the placeholder-frame check; live frames only gate the shutter/detection.
  videoReady.value = true
  warmDetector()
  await waitForLiveFrames(sampleVideoFrame)
  if (step.value === 'capture' && stream.value === result.stream) {
    cameraLive.value = true
    warmRestore()
    tracker.reset()
    detectOnce()
    scheduleDetect()
  }
}

function stopCamera() {
  unwatchTrack?.()
  unwatchTrack = null
  stopDetect()
  videoReady.value = false
  cameraLive.value = false
  detected.value = null
  snapped.value = null
  for (const track of stream.value?.getTracks() ?? []) track.stop()
  stream.value = null
}

onMounted(() => {
  if (step.value === 'capture') void startCamera()
  // Rotation doesn't recreate the activity, so re-assert the bar style after
  // the native config-change fallback runs.
  window.addEventListener('resize', refreshSystemBars)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', refreshSystemBars)
  restoreThemeBars()
  stopCamera()
})

// Search is a modal over the current step (capture or confirm): the step
// itself is never replaced, so cancelling it returns to the same state.
// Outside crop the scanner paints its own dark surface behind the status bar
// (camera stage or search/confirm backdrop), so the bars need light icons
// there. The bottom bar stays light when a light sheet (search/confirm) covers
// the bottom edge, and dark for the full-screen camera/crop.
function refreshSystemBars() {
  const lightBottom = searchOpen.value || step.value === 'confirm'
  syncScanBars(!lightBottom)
}

watch([step, searchOpen, appliedThemeMode], refreshSystemBars, { immediate: true })

// --- live frame ------------------------------------------------------------

// Frames are analyzed at a fixed, tiny width: the detector only needs the
// outline, and it runs several times per second while the camera is live.
const DETECT_WIDTH = 96
const DETECT_INTERVAL = 250

const detected = ref<Rect | null>(null) // share of the video frame
const snapped = ref<Rect | null>(null) // share of the stage, for the overlay
const tracker = new RectTracker()
let detectTimer: number | null = null
let detectCanvas: HTMLCanvasElement | null = null

const frameStyle = computed(() => {
  const box = snapped.value
  if (!box) return undefined
  return {
    left: `${box.x * 100}%`,
    top: `${box.y * 100}%`,
    width: `${box.w * 100}%`,
    height: `${box.h * 100}%`,
    transform: 'none',
  }
})

// Downscales the source to a tiny grayscale copy and looks for the book in
// it; the result is normalized to the source, like the crop rect.
function analyze(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
): Rect | null {
  if (!sourceWidth || !sourceHeight) return null
  const width = DETECT_WIDTH
  const height = Math.max(16, Math.round((width * sourceHeight) / sourceWidth))
  detectCanvas ??= document.createElement('canvas')
  detectCanvas.width = width
  detectCanvas.height = height
  const ctx = detectCanvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(source, 0, 0, width, height)
  const gray = toGray(ctx.getImageData(0, 0, width, height).data, width, height)
  const found = detectBook(gray, width, height)
  if (!found) return null
  return { x: found.x / width, y: found.y / height, w: found.w / width, h: found.h / height }
}

function detectOnce() {
  const el = video.value
  const found = el ? analyze(el, el.videoWidth, el.videoHeight) : null
  const stable = tracker.push(found)
  detected.value = stable
  snapped.value =
    stable && el && stage.value
      ? toStageRect(
          {
            x: stable.x * el.videoWidth,
            y: stable.y * el.videoHeight,
            w: stable.w * el.videoWidth,
            h: stable.h * el.videoHeight,
          },
          { width: el.videoWidth, height: el.videoHeight },
          { width: stage.value.clientWidth, height: stage.value.clientHeight },
        )
      : null
}

function scheduleDetect() {
  if (detectTimer !== null) return
  detectTimer = window.setTimeout(runDetect, DETECT_INTERVAL)
}

function runDetect() {
  detectTimer = null
  if (step.value !== 'capture' || !videoReady.value) return
  detectOnce()
  scheduleDetect()
}

function stopDetect() {
  if (detectTimer !== null) window.clearTimeout(detectTimer)
  detectTimer = null
}

async function capture() {
  const el = video.value
  if (!el?.videoWidth) return
  tapFeedback()
  // The outline highlighted in the preview is where the crop starts. Read it
  // before stopCamera clears it, and anchor the refinement to it too.
  const aim = detected.value
  resetCrop(sideQuad(activeSide.value))
  if (aim) setCrop(aim)
  const canvas = document.createElement('canvas')
  canvas.width = el.videoWidth
  canvas.height = el.videoHeight
  canvas.getContext('2d')?.drawImage(el, 0, 0)
  photo.value = canvas.toDataURL('image/jpeg', 0.92)
  stopCamera()
  step.value = 'crop'
  // Scan around the aimed outline: where the user aimed in the preview, with
  // room for a rough outline. Without a live detection the guide frame is the
  // aim.
  void refineCrop(canvas, canvas.width, canvas.height, aim ?? quadBounds(corners))
}

function openGallery() {
  fileInput.value?.click()
}

function openSearch(from: 'capture' | 'confirm' = 'capture') {
  tapFeedback()
  cancelAuto()
  if (step.value === 'capture') stopCamera()
  searchFrom.value = from
  searchOpen.value = true
}

function cancelSearch() {
  searchOpen.value = false
  if (searchFrom.value === 'capture' && step.value === 'capture') void startCamera()
}

function pickFound(meta: Parameters<typeof pick>[0]) {
  searchOpen.value = false
  if (searchFrom.value === 'capture') {
    reset()
    editingSpine.value = false
    photo.value = ''
    cropped.value = ''
    spineSize.value = undefined
  } else {
    form.title = ''
    form.author = ''
    form.isbn = ''
    form.pages = undefined
    coverBack.value = ''
  }
  pick(meta)
  step.value = 'confirm'
}

async function aimCrop(side: PhotoSide) {
  resetCrop(sideQuad(side))
  const img = await decodeImage(photo.value)
  // The user may have switched sides or left the crop while it decoded.
  if (step.value !== 'crop' || activeSide.value !== side) return
  if (!img) return
  const rect = analyze(img, img.naturalWidth, img.naturalHeight)
  if (rect) setCrop(rect)
  void refineCrop(img, img.naturalWidth, img.naturalHeight, quadBounds(corners))
}

async function onFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) {
    onFileCancel()
    return
  }
  photo.value = await readFileAsDataURL(file)
  input.value = ''
  stopCamera()
  step.value = 'crop'
  await aimCrop(activeSide.value)
}

// --- crop ------------------------------------------------------------------

// Runs the learned restoration model on a cropped side (cover or spine); when
// the model is unavailable (or fails) the classic-normalised photo is kept.
async function processPhoto(side: PhotoSide, dataUrl: string): Promise<string> {
  restoring.value = true
  try {
    return await enhancePhoto(side, dataUrl)
  } finally {
    restoring.value = false
  }
}

// The quad is warped into an upright image, so an angled spine comes out flat.
async function finishCrop() {
  if (!cropValid.value || restoring.value) return
  const target = photoEdit.value
  const coverScan = editingCoverScan.value
  const wasEditingSpine = editingSpine.value
  const result = await cropPhoto(photo.value)
  if (!result) return
  if (target) {
    const processed = await processPhoto(target.side, result.dataUrl)
    const dataUrl = await alignReplacement(bookById(target.bookId), target.side, processed)
    const patch =
      target.side === 'front'
        ? { cover: dataUrl }
        : target.side === 'back'
          ? { coverBack: dataUrl }
          : { spine: dataUrl }
    await updateBook(target.bookId, patch)
    close()
    return
  }
  if (coverScan) {
    const cover = await processPhoto(coverScan, result.dataUrl)
    editingCoverScan.value = null
    photo.value = ''
    setCoverPhoto(coverScan, cover)
    step.value = 'confirm'
    return
  }
  const side = activeSide.value
  if (side !== 'spine') {
    // A scanned front/back cover becomes that face of the book instead of the
    // spine texture; the front cover also feeds title recognition.
    const cover = await processPhoto(side, result.dataUrl)
    setCoverPhoto(side, cover)
    step.value = 'confirm'
    if (side === 'front' && !form.title.trim()) {
      void autoLookup(result.canvas, result.width, result.height, { side: 'cover' })
    }
    return
  }
  cropped.value = await processPhoto(side, result.dataUrl)
  spineSize.value = bookSizeFromSpine(result.width / result.height)
  editingSpine.value = false
  step.value = 'confirm'
  // Re-shooting an already identified book only updates its spine and
  // dimensions; OCR/lookup runs again only when there is no title yet.
  if (!wasEditingSpine || !form.title.trim()) {
    void autoLookup(result.canvas, result.width, result.height)
  }
}

function retake() {
  abortCrop()
  cancelAuto()
  editingSpine.value = false
  photo.value = ''
  cropped.value = ''
  spineSize.value = undefined
  step.value = 'capture'
  void startCamera()
}

// --- confirm ---------------------------------------------------------------

// Tapping a face/spine on the preview opens the live in-app scanner directly;
// the gallery option lives in the scanner controls.
function changeSpine() {
  tapFeedback()
  editingSpine.value = true
  photo.value = ''
  step.value = 'capture'
  void startCamera()
}

function pickCover(side: 'front' | 'back') {
  tapFeedback()
  editingCoverScan.value = side
  photo.value = ''
  step.value = 'capture'
  void startCamera()
}

function cancelCoverScan() {
  abortCrop()
  stopCamera()
  editingCoverScan.value = null
  photo.value = ''
  step.value = 'confirm'
}

function cancelSpineEdit() {
  abortCrop()
  cancelAuto()
  stopCamera()
  editingSpine.value = false
  photo.value = ''
  step.value = 'confirm'
}

function leaveCapture() {
  if (editingCoverScan.value) cancelCoverScan()
  else if (editingSpine.value) cancelSpineEdit()
  else close()
}

function cancelCrop() {
  if (photoEdit.value) close()
  else if (editingCoverScan.value) cancelCoverScan()
  else if (editingSpine.value) cancelSpineEdit()
  else retake()
}

function onFileCancel() {
  if (step.value === 'confirm') editingSpine.value = false
}

async function save() {
  await saveBook(cropped.value)
}

function findAnother() {
  reset()
  scanSide.value = 'spine'
  retake()
}

function close() {
  const reopen = photoEdit.value?.bookId ?? null
  stopCamera()
  abortCrop()
  editingSpine.value = false
  editingCoverScan.value = null
  photo.value = ''
  reset()
  scanSide.value = 'spine'
  store.photoEdit = null
  searchOpen.value = false
  store.view = 'library'
  if (reopen) store.activeBookId = reopen
}
</script>

<template>
  <div
    class="view scan"
    :class="{ 'scan--crop': step === 'crop', 'scan--confirm': step === 'confirm' }"
  >
    <input
      ref="fileInput"
      type="file"
      accept="image/*"
      hidden
      @change="onFile"
      @cancel="onFileCancel"
    />

    <!-- capture -->
    <template v-if="step === 'capture'">
      <div ref="stage" class="scan__stage">
        <video v-show="!cameraError && videoReady" ref="video" class="scan__video" playsinline muted />
        <div v-if="!cameraError && !videoReady" class="scan__starting">
          <span class="scan__spinner" />
          <p>{{ t('scan.cameraStarting') }}</p>
        </div>
        <div v-if="cameraError" class="scan__no-camera">
          <AppIcon name="image" />
          <p>{{ t(cameraError === 'denied' ? 'scan.cameraDenied' : 'scan.cameraUnavailable') }}</p>
        </div>
        <button type="button" class="scan__close" @click="leaveCapture">
          <AppIcon name="close" />
        </button>
        <ScanSidePicker v-if="canChooseSide" :side="scanSide" @choose="chooseScanSide" />
        <template v-if="!cameraError && videoReady">
          <div
            class="scan__frame"
            :class="{
              'scan__frame--snap': snapped,
              'scan__frame--cover': activeSide !== 'spine',
            }"
            :style="frameStyle"
          />
          <p class="scan__hint"><AppIcon name="scan" /> {{ captureHint }}</p>
        </template>
      </div>
      <ScanCaptureControls
        :can-shoot="!cameraError && videoReady && cameraLive"
        :show-find="canFind"
        @gallery="openGallery"
        @capture="capture"
        @find="openSearch"
      />
    </template>

    <!-- crop -->
    <ScanCropStage
      v-else-if="step === 'crop'"
      :photo="photo"
      :corners="corners"
      :refining="refining"
      :polygon-points="polygonPoints"
      :overlay-path="overlayPath"
      :crop-valid="cropValid"
      @close="cancelCrop"
      @confirm="finishCrop"
      @handle-down="onHandleDown"
    />

    <!-- Gallery photos skip the live preview, so the side choice lives on the crop too. -->
    <ScanSidePicker
      v-if="step === 'crop' && canChooseSide"
      class="scan__kinds--crop"
      :side="scanSide"
      @choose="chooseScanSide"
    />

    <!-- confirm -->
    <Modal :open="step === 'confirm'" class="scan__confirm-modal" @close="close">
      <template v-if="step === 'confirm'">
        <header class="scan__head">
          <button type="button" class="round-btn" @click="findAnother">
            <AppIcon name="back" />
          </button>
          <h1>{{ t('scan.addBook') }}</h1>
          <button type="button" class="round-btn" @click="close">
            <AppIcon name="close" />
          </button>
        </header>

        <div class="scan__confirm">
          <Book3D
            class="scan__book3d"
            :spine="cropped || undefined"
            :cover="coverUrl || undefined"
            :cover-back="coverBack || undefined"
            :title="form.title"
            :author="form.author"
            :size="bookSize"
            :render-quality="store.settings.renderQuality"
            :cover-quality="store.settings.coverQuality"
            @pick-cover="pickCover"
            @pick-spine="changeSpine"
          />

          <ScanConfirmPanel
            v-model:title="form.title"
            v-model:author="form.author"
            v-model:pages="form.pages"
            v-model:status="status"
            :results="results"
            :lookup-message="lookupMessage"
            :form-error="formError"
            :can-save="canSave"
            @find-book="openSearch('confirm')"
            @pick="pick"
            @save="save"
            @clear-error="formError = false"
          />
        </div>
      </template>
    </Modal>

    <!-- Search sits above both the live capture and the confirm sheet. -->
    <ScanSearchPanel :open="searchOpen" @close="cancelSearch" @pick="pickFound" />

    <div v-if="restoring" class="scan__restoring" role="status" aria-live="polite">
      <span class="scan__restoring-spinner" aria-hidden="true" />
      <p>{{ t('scan.restoringCover') }}</p>
    </div>
  </div>
</template>
