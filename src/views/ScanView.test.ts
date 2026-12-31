import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { i18n } from '../i18n'
import { toStageRect } from '../detection'
import { expandArea } from '../engine/spine'
import ScanView from './ScanView.vue'

const mocks = vi.hoisted(() => ({
  addBook: vi.fn(),
  updateBook: vi.fn(),
  detect: vi.fn(),
  detectSubject: vi.fn(),
  detectSpine: vi.fn(),
  openCamera: vi.fn(),
  waitForLiveFrames: vi.fn(),
  readImageFile: vi.fn(),
  downloadCover: vi.fn(),
  lookupByISBN: vi.fn(),
  searchBooks: vi.fn(),
  browseBooks: vi.fn(),
  toISBN13: vi.fn(),
  recognizeSpine: vi.fn(),
  recognizeCover: vi.fn(),
  preloadDetector: vi.fn(() => Promise.resolve()),
  restoreCover: vi.fn(async (): Promise<string | null> => null),
  restoreSpine: vi.fn(async (): Promise<string | null> => null),
  preloadRestore: vi.fn(() => Promise.resolve()),
  bookById: vi.fn(
    (): { cover?: string; coverBack?: string; spine?: string } | undefined => undefined,
  ),
  syncScanBars: vi.fn(),
  restoreThemeBars: vi.fn(),
  syncCropBars: vi.fn(),
  store: {
    view: 'scan',
    activeBookId: null as string | null,
    photoEdit: null as { bookId: string; side: 'front' | 'back' | 'spine' } | null,
    settings: { lang: 'ru', detectModel: 'balanced', renderQuality: 'high', coverQuality: 'low' },
  },
}))

vi.mock('../camera', () => ({
  openCamera: mocks.openCamera,
  waitForLiveFrames: mocks.waitForLiveFrames,
  watchTrackEnd: vi.fn(() => () => {}),
}))
vi.mock('../imageFile', () => ({
  readFileAsDataURL: vi.fn(async () => 'data:image/jpeg;base64,shot'),
  readImageFile: mocks.readImageFile,
  decodeImage: vi.fn(async () => {
    const img = new Image()
    img.src = 'data:image/jpeg;base64,shot'
    return img
  }),
}))
vi.mock('../haptics', () => ({ tapFeedback: vi.fn() }))
vi.mock('../cover', () => ({ downloadCover: mocks.downloadCover }))
vi.mock('../metadata', () => ({
  lookupByISBN: mocks.lookupByISBN,
  searchBooks: mocks.searchBooks,
  browseBooks: mocks.browseBooks,
  toISBN13: mocks.toISBN13,
}))
vi.mock('../store', () => ({
  addBook: mocks.addBook,
  updateBook: mocks.updateBook,
  bookById: mocks.bookById,
  store: mocks.store,
}))
vi.mock('../engine/detect', () => ({
  detectBook: mocks.detect,
  toGray: (data: unknown) => data,
}))
vi.mock('../ocr', () => ({
  detectBook: mocks.detectSubject,
  detectSpine: mocks.detectSpine,
  recognizeSpine: mocks.recognizeSpine,
  recognizeCover: mocks.recognizeCover,
  preloadDetector: mocks.preloadDetector,
}))
vi.mock('../restore', () => ({
  restoreCover: mocks.restoreCover,
  restoreSpine: mocks.restoreSpine,
  preloadRestore: mocks.preloadRestore,
}))
vi.mock('../theme', async () => {
  const { ref } = await import('vue')
  return {
    appliedThemeMode: ref('light'),
    syncScanBars: mocks.syncScanBars,
    restoreThemeBars: mocks.restoreThemeBars,
    syncCropBars: mocks.syncCropBars,
  }
})

// Detector output is 96x72 for a 640x480 video: a tall spine-like box.
const DETECTED = { x: 40, y: 4, w: 12, h: 60 }
const DETECTED_SHARE = {
  x: DETECTED.x / 96,
  y: DETECTED.y / 72,
  w: DETECTED.w / 96,
  h: DETECTED.h / 72,
}
// The saliency model latching onto a face in the middle of the photo.
const FACE = { x: 64, y: 70, w: 480, h: 340, score: 255 }

const mounted: VueWrapper[] = []
let videoWidth: PropertyDescriptor | undefined
let videoHeight: PropertyDescriptor | undefined
let srcObject: PropertyDescriptor | undefined
let decode: PropertyDescriptor | undefined
let naturalWidth: PropertyDescriptor | undefined
let naturalHeight: PropertyDescriptor | undefined
let clientWidth: PropertyDescriptor | undefined
let clientHeight: PropertyDescriptor | undefined

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  mocks.waitForLiveFrames.mockResolvedValue(undefined)
  mocks.detect.mockReturnValue(DETECTED)
  mocks.detectSubject.mockResolvedValue(null)
  mocks.detectSpine.mockResolvedValue(null)
  mocks.readImageFile.mockResolvedValue('data:image/jpeg;base64,cover')
  mocks.downloadCover.mockResolvedValue('data:image/jpeg;base64,cached-cover')
  mocks.lookupByISBN.mockResolvedValue(null)
  mocks.searchBooks.mockResolvedValue([])
  mocks.browseBooks.mockResolvedValue([])
  mocks.toISBN13.mockReturnValue(undefined)
  mocks.recognizeSpine.mockResolvedValue(null)
  mocks.recognizeCover.mockResolvedValue(null)
  mocks.restoreCover.mockResolvedValue(null)
  mocks.restoreSpine.mockResolvedValue(null)
  mocks.bookById.mockReturnValue(undefined)
  mocks.store.settings.detectModel = 'balanced'
  mocks.store.settings.renderQuality = 'high'
  mocks.store.settings.coverQuality = 'low'
  mocks.store.view = 'scan'
  mocks.store.activeBookId = null
  mocks.store.photoEdit = null
  mocks.addBook.mockClear()
  mocks.updateBook.mockClear()
  const track = {
    stop: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] }
  Object.defineProperty(stream, Symbol.toStringTag, { value: 'MediaStream' })
  mocks.openCamera.mockResolvedValue({ ok: true, stream })
  srcObject = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'srcObject')
  Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', {
    configurable: true,
    writable: true,
    value: null,
  })
  videoWidth = Object.getOwnPropertyDescriptor(HTMLVideoElement.prototype, 'videoWidth')
  videoHeight = Object.getOwnPropertyDescriptor(HTMLVideoElement.prototype, 'videoHeight')
  Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', {
    configurable: true,
    get: () => 640,
  })
  Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', {
    configurable: true,
    get: () => 480,
  })
  clientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')
  clientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight')
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 400,
  })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 800,
  })
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  decode = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'decode')
  naturalWidth = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'naturalWidth')
  naturalHeight = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'naturalHeight')
  Object.defineProperty(HTMLImageElement.prototype, 'decode', {
    configurable: true,
    value: () => Promise.resolve(),
  })
  Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', {
    configurable: true,
    get: () => 640,
  })
  Object.defineProperty(HTMLImageElement.prototype, 'naturalHeight', {
    configurable: true,
    get: () => 480,
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
    fillRect: vi.fn(),
    putImageData: vi.fn(),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4),
      width: w,
      height: h,
    }),
  } as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,shot')
  vi.stubGlobal(
    'ImageData',
    class {
      data: Uint8ClampedArray
      width: number
      height: number
      constructor(data: Uint8ClampedArray, width: number, height: number) {
        this.data = data
        this.width = width
        this.height = height
      }
    },
  )
})

afterEach(() => {
  while (mounted.length) mounted.pop()?.unmount()
  document.body.innerHTML = ''
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  if (videoWidth) Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', videoWidth)
  if (videoHeight) Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', videoHeight)
  if (srcObject) Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', srcObject)
  else Reflect.deleteProperty(HTMLMediaElement.prototype, 'srcObject')
  for (const [key, saved] of [
    ['decode', decode],
    ['naturalWidth', naturalWidth],
    ['naturalHeight', naturalHeight],
  ] as const) {
    if (saved) Object.defineProperty(HTMLImageElement.prototype, key, saved)
    else Reflect.deleteProperty(HTMLImageElement.prototype, key)
  }
  if (clientWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', clientWidth)
  if (clientHeight) Object.defineProperty(HTMLElement.prototype, 'clientHeight', clientHeight)
})

function expectRectClose(
  actual: { x: number; y: number; w: number; h: number },
  expected: { x: number; y: number; w: number; h: number },
) {
  expect(actual.x).toBeCloseTo(expected.x, 6)
  expect(actual.y).toBeCloseTo(expected.y, 6)
  expect(actual.w).toBeCloseTo(expected.w, 6)
  expect(actual.h).toBeCloseTo(expected.h, 6)
}

const Book3DStub = {
  name: 'Book3D',
  props: [
    'spine',
    'cover',
    'coverBack',
    'title',
    'author',
    'size',
    'renderQuality',
    'coverQuality',
  ],
  emits: ['pickCover', 'pickSpine'],
  template: `<div class="book3d-stub" />`,
}

async function mountScan(): Promise<VueWrapper> {
  const wrapper = mount(ScanView, {
    global: { plugins: [i18n], stubs: { Book3D: Book3DStub, teleport: true } },
    attachTo: document.body,
  })
  mounted.push(wrapper)
  await vi.advanceTimersByTimeAsync(0)
  await flushPromises()
  await nextTick()
  return wrapper
}

describe('ScanView capture flow', () => {
  it('highlights the live outline but never takes the shot on its own', async () => {
    const wrapper = await mountScan()
    // Enough ticks for the old steady-hits auto capture to fire several times.
    await vi.advanceTimersByTimeAsync(3000)
    await flushPromises()

    expect(mocks.detect.mock.calls.length).toBeGreaterThan(4)
    const frame = wrapper.find('.scan__frame--snap')
    expect(frame.exists()).toBe(true)
    expect(wrapper.find('.scan__shutter').exists()).toBe(true)
    expect(wrapper.find('.crop__stage').exists()).toBe(false)

    // The live rect is a share of the video frame; it must be mapped onto the
    // stage in video pixels, not treated as pixels (that shrank it to a dot).
    const expected = toStageRect(
      {
        x: DETECTED_SHARE.x * 640,
        y: DETECTED_SHARE.y * 480,
        w: DETECTED_SHARE.w * 640,
        h: DETECTED_SHARE.h * 480,
      },
      { width: 640, height: 480 },
      { width: 400, height: 800 },
    )
    if (!expected) throw new Error('expected a stage rect')
    const style = (frame.element as HTMLElement).style
    expect(Number.parseFloat(style.left)).toBeCloseTo(expected.x * 100, 3)
    expect(Number.parseFloat(style.top)).toBeCloseTo(expected.y * 100, 3)
    expect(Number.parseFloat(style.width)).toBeCloseTo(expected.w * 100, 3)
    expect(Number.parseFloat(style.height)).toBeCloseTo(expected.h * 100, 3)
  })

  it('starts the crop on the highlighted frame and scans around it on the shutter', async () => {
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()

    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()

    expect(wrapper.find('.crop__stage').exists()).toBe(true)
    expect(mocks.detectSubject).toHaveBeenCalledTimes(1)
    const area = mocks.detectSubject.mock.calls[0][3]
    expect(area).toBeDefined()
    expectRectClose(area, expandArea(DETECTED_SHARE, 0.15))
    const handle = wrapper.find('.crop__handle')
    expect(Number.parseFloat((handle.element as HTMLElement).style.left)).toBeCloseTo(
      DETECTED_SHARE.x * 100,
      3,
    )
  })

  it('keeps the crop on the aimed outline when the model finds another subject', async () => {
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()
    mocks.detectSubject.mockResolvedValue(FACE)

    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    await vi.advanceTimersByTimeAsync(1000)
    await flushPromises()

    const handle = wrapper.find('.crop__handle').element as HTMLElement
    expect(Number.parseFloat(handle.style.left)).toBeCloseTo(DETECTED_SHARE.x * 100, 3)
    expect(Number.parseFloat(handle.style.top)).toBeCloseTo(DETECTED_SHARE.y * 100, 3)
  })

  it('opens the crop as a full-screen editor without header or bottom bars', async () => {
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()

    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()

    expect(wrapper.find('.scan--crop').exists()).toBe(true)
    expect(wrapper.find('.crop__close').exists()).toBe(true)
    expect(wrapper.find('.crop__confirm').exists()).toBe(true)
    expect(wrapper.find('.scan__head').exists()).toBe(false)
    expect(wrapper.find('.scan__actions').exists()).toBe(false)

    await wrapper.find('.crop__close').trigger('click')
    await flushPromises()
    expect(wrapper.find('.crop__stage').exists()).toBe(false)
  })

  it('preloads the selected detection model while the scan view opens', async () => {
    mocks.store.settings.detectModel = 'sivu'
    await mountScan()
    expect(mocks.preloadDetector).toHaveBeenCalledWith('sivu')
  })

  it('shows the camera preview before live frames arrive and gates the shutter on them', async () => {
    mocks.store.settings.detectModel = 'sivu'
    let release: () => void = () => {}
    mocks.waitForLiveFrames.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve
        }),
    )
    const wrapper = await mountScan()
    const video = wrapper.find('.scan__video')
    expect(video.exists()).toBe(true)
    expect((video.element as HTMLElement).style.display).not.toBe('none')
    expect(wrapper.find('.scan__starting').exists()).toBe(false)
    expect(wrapper.find('.scan__shutter').attributes('disabled')).toBeDefined()
    expect(mocks.preloadDetector).toHaveBeenCalledWith('sivu')
    expect(mocks.preloadRestore).not.toHaveBeenCalled()

    release()
    await flushPromises()
    await nextTick()

    expect(wrapper.find('.scan__shutter').attributes('disabled')).toBeUndefined()
    expect(mocks.preloadRestore).toHaveBeenCalled()
  })

  it('uses the cover-aware detector path for every profile like photo replacement', async () => {
    mocks.store.settings.detectModel = 'speed'
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()
    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()

    expect(mocks.detectSubject).toHaveBeenCalledTimes(1)
    expect(mocks.detectSubject.mock.calls[0][4]).toBe('balanced')
    expect(mocks.detectSpine).toHaveBeenCalledTimes(1)
    expect(mocks.detectSpine.mock.calls[0][4]).toBe('speed')
  })

  it('moves the crop corners onto a tilted detected quad', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: true })),
    )
    const tilted = {
      x: 267,
      y: 20,
      w: 83,
      h: 410,
      score: 255,
      quad: [
        { x: 267, y: 27 },
        { x: 343, y: 20 },
        { x: 350, y: 425 },
        { x: 273, y: 430 },
      ],
    }
    mocks.detectSubject.mockResolvedValue(tilted)
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()
    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()

    const handles = wrapper.findAll('.crop__handle')
    expect(Number.parseFloat((handles[0].element as HTMLElement).style.left)).toBeCloseTo(
      (267 / 640) * 100,
      3,
    )
    expect(Number.parseFloat((handles[1].element as HTMLElement).style.top)).toBeCloseTo(
      (20 / 480) * 100,
      3,
    )
    expect(Number.parseFloat((handles[3].element as HTMLElement).style.left)).toBeCloseTo(
      (273 / 640) * 100,
      3,
    )
  })

  it('shows the 3D preview after crop, takes front/back cover photos and saves them', async () => {
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()
    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()

    const book = wrapper.findComponent({ name: 'Book3D' })
    expect(book.exists()).toBe(true)
    expect(book.props('spine')).toBe('data:image/jpeg;base64,shot')
    expect(book.props('renderQuality')).toBe('high')
    expect(book.props('coverQuality')).toBe('low')

    const inputClick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    const preview = () => wrapper.findComponent({ name: 'Book3D' })
    const choose = async (side: 'front' | 'back', data: string) => {
      mocks.detectSubject.mockClear()
      inputClick.mockClear()
      preview().vm.$emit('pickCover', side)
      await nextTick()
      await flushPromises()
      expect(inputClick).not.toHaveBeenCalled()
      expect(wrapper.find('.photo-source').exists()).toBe(false)
      expect(wrapper.find('.scan__shutter').exists()).toBe(true)
      await wrapper.find('.scan__side').trigger('click')
      expect(inputClick).toHaveBeenCalled()
      const file = new File(['photo'], `${side}.jpg`, { type: 'image/jpeg' })
      const fileInput = wrapper.find('input[type="file"]')
      Object.defineProperty(fileInput.element, 'files', { configurable: true, value: [file] })
      await fileInput.trigger('change')
      await flushPromises()
      // Replacing a cover runs the photo through the same crop editor as scanning.
      expect(wrapper.find('.crop__stage').exists()).toBe(true)
      expect(wrapper.findAll('.crop__handle')).toHaveLength(4)
      expect(mocks.detectSubject).toHaveBeenCalled()
      vi.mocked(HTMLCanvasElement.prototype.toDataURL).mockReturnValueOnce(data)
      await wrapper.find('.crop__confirm').trigger('click')
      await flushPromises()
      await nextTick()
      expect(wrapper.find('.crop__stage').exists()).toBe(false)
    }

    await choose('front', 'data:front')
    expect(preview().props('cover')).toBe('data:front')
    await choose('back', 'data:back')
    expect(preview().props('coverBack')).toBe('data:back')

    await wrapper.find('.scan__fields input').setValue('Идиот')
    const save = wrapper
      .findAll('button')
      .find((b) => b.text() === i18n.global.t('scan.addToShelf'))
    expect(save).toBeDefined()
    await save?.trigger('click')
    await flushPromises()
    expect(mocks.addBook).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Идиот',
        spine: 'data:image/jpeg;base64,shot',
        cover: 'data:front',
        coverBack: 'data:back',
      }),
    )
  })

  it('scans a front cover in the add flow and saves it as the cover', async () => {
    mocks.detect.mockReturnValue(null)
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()

    await wrapper.find('.scan__kind[data-side="front"]').trigger('click')
    expect(wrapper.find('.scan__hint').text()).toContain(i18n.global.t('scan.hintCover'))
    expect(wrapper.find('.scan__frame--cover').exists()).toBe(true)

    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    expect(wrapper.find('.crop__stage').exists()).toBe(true)
    // Without a live detection the crop starts on the wide cover aim.
    const handle = wrapper.find('.crop__handle').element as HTMLElement
    expect(Number.parseFloat(handle.style.left)).toBeCloseTo(20, 3)
    expect(Number.parseFloat(handle.style.top)).toBeCloseTo(5, 3)
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()

    const book = wrapper.findComponent({ name: 'Book3D' })
    expect(book.props('cover')).toBe('data:image/jpeg;base64,shot')
    expect(book.props('spine')).toBeUndefined()

    await wrapper.find('.scan__fields input').setValue('Идиот')
    const save = wrapper
      .findAll('button')
      .find((b) => b.text() === i18n.global.t('scan.addToShelf'))
    await save?.trigger('click')
    await flushPromises()
    expect(mocks.addBook).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Идиот', cover: 'data:image/jpeg;base64,shot' }),
    )
    expect(mocks.addBook.mock.calls[0][0].spine).toBeUndefined()
  })

  it('restores a scanned front cover and shows progress while the model runs', async () => {
    mocks.detect.mockReturnValue(null)
    let finishRestore: (value: string | null) => void = () => {}
    mocks.restoreCover.mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          finishRestore = resolve
        }),
    )
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()
    expect(mocks.preloadRestore).toHaveBeenCalled()

    await wrapper.find('.scan__kind[data-side="front"]').trigger('click')
    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    await wrapper.find('.crop__confirm').trigger('click')
    await nextTick()
    await flushPromises()

    expect(mocks.restoreCover).toHaveBeenCalledWith('data:image/jpeg;base64,shot')
    expect(wrapper.find('.scan__restoring').exists()).toBe(true)

    finishRestore('data:image/jpeg;base64,restored')
    await flushPromises()
    await nextTick()

    expect(wrapper.find('.scan__restoring').exists()).toBe(false)
    const book = wrapper.findComponent({ name: 'Book3D' })
    expect(book.props('cover')).toBe('data:image/jpeg;base64,restored')
  })

  it('keeps the classic crop when restoration fails', async () => {
    mocks.detect.mockReturnValue(null)
    mocks.restoreCover.mockResolvedValueOnce(null)
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()

    await wrapper.find('.scan__kind[data-side="front"]').trigger('click')
    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()
    expect(wrapper.findComponent({ name: 'Book3D' }).props('cover')).toBe(
      'data:image/jpeg;base64,shot',
    )
  })

  it('restores a scanned spine without calling the cover path', async () => {
    mocks.detect.mockReturnValue(null)
    mocks.restoreSpine.mockResolvedValueOnce('data:image/jpeg;base64,restored-spine')
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()

    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()
    expect(mocks.restoreCover).not.toHaveBeenCalled()
    expect(mocks.restoreSpine).toHaveBeenCalledWith('data:image/jpeg;base64,shot')
    expect(wrapper.findComponent({ name: 'Book3D' }).props('spine')).toBe(
      'data:image/jpeg;base64,restored-spine',
    )
  })

  it('scans a back cover in the add flow and keeps it as the back cover', async () => {
    mocks.detect.mockReturnValue(null)
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()

    await wrapper.find('.scan__kind[data-side="back"]').trigger('click')
    expect(wrapper.find('.scan__hint').text()).toContain(i18n.global.t('scan.hintBack'))
    expect(wrapper.find('.scan__frame--cover').exists()).toBe(true)

    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()

    const book = wrapper.findComponent({ name: 'Book3D' })
    expect(book.props('coverBack')).toBe('data:image/jpeg;base64,shot')
    expect(book.props('cover')).toBeUndefined()
    expect(mocks.recognizeSpine).not.toHaveBeenCalled()

    await wrapper.find('.scan__fields input').setValue('Идиот')
    const save = wrapper
      .findAll('button')
      .find((b) => b.text() === i18n.global.t('scan.addToShelf'))
    await save?.trigger('click')
    await flushPromises()
    expect(mocks.addBook).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Идиот',
        coverBack: 'data:image/jpeg;base64,shot',
      }),
    )
    expect(mocks.addBook.mock.calls[0][0].spine).toBeUndefined()
  })

  it('keeps the side choice in the gallery crop and saves the side picked there', async () => {
    mocks.detect.mockReturnValue(null)
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()

    const icons = wrapper.findAll('.scan__kind').map((tab) => tab.find('svg.icon').html())
    expect(icons).toHaveLength(3)
    expect(icons.every(Boolean)).toBe(true)
    expect(new Set(icons).size).toBe(3)

    const fileInput = wrapper.findAll('input[type="file"]')[0]
    if (!fileInput) throw new Error('Expected the photo file input')
    Object.defineProperty(fileInput.element, 'files', {
      configurable: true,
      value: [new File(['photo'], 'back.jpg', { type: 'image/jpeg' })],
    })
    await fileInput.trigger('change')
    await flushPromises()

    // A gallery photo opens the crop directly, yet the side tabs stay there.
    expect(wrapper.find('.crop__stage').exists()).toBe(true)
    const cropTabs = wrapper.findAll('.scan__kinds--crop .scan__kind')
    expect(cropTabs).toHaveLength(3)
    expect(cropTabs.every((tab) => tab.find('svg.icon').exists())).toBe(true)
    expect(wrapper.find('.scan__kinds--crop .scan__kind--active').attributes('data-side')).toBe(
      'spine',
    )
    let handles = wrapper.findAll('.crop__handle')
    expect(Number.parseFloat((handles[0].element as HTMLElement).style.left)).toBeCloseTo(30, 3)

    await wrapper.find('.scan__kinds--crop .scan__kind[data-side="back"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('.scan__kinds--crop .scan__kind--active').attributes('data-side')).toBe(
      'back',
    )
    handles = wrapper.findAll('.crop__handle')
    expect(Number.parseFloat((handles[0].element as HTMLElement).style.left)).toBeCloseTo(20, 3)
    expect(Number.parseFloat((handles[0].element as HTMLElement).style.top)).toBeCloseTo(5, 3)

    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()

    const book = wrapper.findComponent({ name: 'Book3D' })
    expect(book.props('coverBack')).toBe('data:image/jpeg;base64,shot')
    expect(book.props('cover')).toBeUndefined()
    expect(book.props('spine')).toBeUndefined()
    expect(mocks.recognizeSpine).not.toHaveBeenCalled()
  })

  it('keeps a scanned front cover when the online lookup finds a cover', async () => {
    mocks.recognizeCover.mockResolvedValue({
      title: 'Идиот',
      author: 'Фёдор Достоевский',
      text: 'Фёдор Достоевский Идиот',
      confidence: 0.95,
    })
    mocks.searchBooks.mockResolvedValue([
      {
        title: 'Идиот',
        author: 'Фёдор Достоевский',
        cover: 'https://covers.openlibrary.org/b/id/77-L.jpg',
        source: 'openlibrary',
      },
    ])
    mocks.detect.mockReturnValue(null)
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()

    await wrapper.find('.scan__kind[data-side="front"]').trigger('click')
    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()

    expect(mocks.recognizeCover).toHaveBeenCalledTimes(1)
    expect(mocks.recognizeSpine).not.toHaveBeenCalled()
    const book = wrapper.findComponent({ name: 'Book3D' })
    expect(book.props('cover')).toBe('data:image/jpeg;base64,shot')
    const fields = wrapper.findAll('.scan__fields input')
    expect((fields[0].element as HTMLInputElement).value).toBe('Идиот')
  })

  it('uses cover-aware detection for a cover photo opened from the sheet', async () => {
    mocks.store.settings.detectModel = 'speed'
    mocks.store.photoEdit = { bookId: 'book-1', side: 'back' }
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()

    expect(wrapper.find('.scan__hint').text()).toContain(i18n.global.t('scan.hintBack'))
    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()

    expect(mocks.detectSubject).toHaveBeenCalledTimes(1)
    expect(mocks.detectSubject.mock.calls[0][4]).toBe('balanced')
  })

  it('keeps the confirm screen and form when the shelf has no room for the book', async () => {
    mocks.addBook.mockResolvedValueOnce(null)
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()
    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()

    await wrapper.find('.scan__fields input').setValue('Идиот')
    const save = wrapper
      .findAll('button')
      .find((b) => b.text() === i18n.global.t('scan.addToShelf'))
    await save?.trigger('click')
    await flushPromises()

    expect(mocks.addBook).toHaveBeenCalledWith(expect.objectContaining({ title: 'Идиот' }))
    expect(wrapper.find('.scan__fields').exists()).toBe(true)
    expect((wrapper.find('.scan__fields input').element as HTMLInputElement).value).toBe('Идиот')
  })

  it('re-shoots only the spine from the confirm screen and keeps the form and covers', async () => {
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()
    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()

    const book = wrapper.findComponent({ name: 'Book3D' })
    expect(wrapper.find('.book-photo-hint').exists()).toBe(true)
    expect(wrapper.find('.book-photo-btn').exists()).toBe(false)
    expect(book.props('spine')).toBe('data:image/jpeg;base64,shot')

    await wrapper.find('.scan__fields input').setValue('Идиот')
    book.vm.$emit('pickCover', 'front')
    await nextTick()
    await flushPromises()
    expect(wrapper.find('.photo-source').exists()).toBe(false)
    expect(wrapper.find('.scan__shutter').exists()).toBe(true)
    await wrapper.find('.scan__side').trigger('click')
    const fileInput = wrapper.find('input[type="file"]')
    Object.defineProperty(fileInput.element, 'files', {
      configurable: true,
      value: [new File(['photo'], 'front.jpg', { type: 'image/jpeg' })],
    })
    await fileInput.trigger('change')
    await flushPromises()
    expect(wrapper.find('.crop__stage').exists()).toBe(true)
    vi.mocked(HTMLCanvasElement.prototype.toDataURL).mockReturnValueOnce('data:front')
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    expect(wrapper.findComponent({ name: 'Book3D' }).props('cover')).toBe('data:front')

    wrapper.findComponent({ name: 'Book3D' }).vm.$emit('pickSpine')
    await nextTick()
    await flushPromises()
    expect(wrapper.find('.scan__shutter').exists()).toBe(true)

    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    vi.mocked(HTMLCanvasElement.prototype.toDataURL).mockReturnValueOnce('data:new-spine')
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()

    expect(wrapper.findComponent({ name: 'Book3D' }).props('spine')).toBe('data:new-spine')
    expect(wrapper.findComponent({ name: 'Book3D' }).props('cover')).toBe('data:front')
    expect((wrapper.find('.scan__fields input').element as HTMLInputElement).value).toBe('Идиот')
    // The book already has a title, so the spine swap does not re-run OCR.
    expect(mocks.recognizeSpine).toHaveBeenCalledTimes(1)
  })

  it('keeps the old spine when re-shooting it is cancelled', async () => {
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()
    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()

    // Cancel from the capture step.
    wrapper.findComponent({ name: 'Book3D' }).vm.$emit('pickSpine')
    await nextTick()
    await flushPromises()
    await wrapper.find('.scan__close').trigger('click')
    await flushPromises()
    expect(wrapper.findComponent({ name: 'Book3D' }).props('spine')).toBe(
      'data:image/jpeg;base64,shot',
    )
    expect(wrapper.find('.scan__fields').exists()).toBe(true)

    // Cancel from the crop step.
    wrapper.findComponent({ name: 'Book3D' }).vm.$emit('pickSpine')
    await nextTick()
    await flushPromises()
    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    await wrapper.find('.crop__close').trigger('click')
    await flushPromises()
    expect(wrapper.findComponent({ name: 'Book3D' }).props('spine')).toBe(
      'data:image/jpeg;base64,shot',
    )
    expect(wrapper.find('.scan__fields').exists()).toBe(true)
  })

  it('re-shoots the spine from the scanner gallery', async () => {
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()
    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()

    await wrapper.find('.scan__fields input').setValue('Идиот')
    const inputClick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    const fileInput = wrapper.findAll('input[type="file"]')[0]
    if (!fileInput) throw new Error('Expected the photo file input')
    wrapper.findComponent({ name: 'Book3D' }).vm.$emit('pickSpine')
    await nextTick()
    await flushPromises()
    expect(inputClick).not.toHaveBeenCalled()
    expect(wrapper.find('.photo-source').exists()).toBe(false)
    await wrapper.find('.scan__side').trigger('click')
    expect(inputClick).toHaveBeenCalled()

    Object.defineProperty(fileInput.element, 'files', {
      configurable: true,
      value: [new File(['photo'], 'spine.jpg', { type: 'image/jpeg' })],
    })
    await fileInput.trigger('change')
    await flushPromises()
    expect(wrapper.find('.crop__stage').exists()).toBe(true)
    vi.mocked(HTMLCanvasElement.prototype.toDataURL).mockReturnValueOnce('data:file-spine')
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()

    expect(wrapper.findComponent({ name: 'Book3D' }).props('spine')).toBe('data:file-spine')
    expect((wrapper.find('.scan__fields input').element as HTMLInputElement).value).toBe('Идиот')
  })

  it('re-shoots a cover with the in-app scanner instead of the system camera app', async () => {
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()
    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()

    const book = wrapper.findComponent({ name: 'Book3D' })
    await wrapper.find('.scan__fields input').setValue('Идиот')
    const inputClick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    book.vm.$emit('pickCover', 'front')
    await nextTick()
    await flushPromises()
    expect(inputClick).not.toHaveBeenCalled()
    expect(wrapper.find('.photo-source').exists()).toBe(false)

    expect(wrapper.find('.scan__shutter').exists()).toBe(true)
    expect(wrapper.find('.scan__hint').text()).toContain(i18n.global.t('scan.hintCover'))
    expect(wrapper.find('.scan__side--right').exists()).toBe(false)

    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    expect(wrapper.find('.crop__stage').exists()).toBe(true)
    vi.mocked(HTMLCanvasElement.prototype.toDataURL).mockReturnValueOnce('data:cover-scan')
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()

    expect(wrapper.findComponent({ name: 'Book3D' }).props('cover')).toBe('data:cover-scan')
    expect(wrapper.findComponent({ name: 'Book3D' }).props('spine')).toBe(
      'data:image/jpeg;base64,shot',
    )
    expect((wrapper.find('.scan__fields input').element as HTMLInputElement).value).toBe('Идиот')
  })

  it('updates an existing book photo through the scanner and reopens its sheet', async () => {
    mocks.store.photoEdit = { bookId: 'book-1', side: 'front' }
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()

    expect(wrapper.find('.scan__shutter').exists()).toBe(true)
    expect(wrapper.find('.scan__hint').text()).toContain(i18n.global.t('scan.hintCover'))
    expect(wrapper.find('.scan__side--right').exists()).toBe(false)

    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    expect(wrapper.find('.crop__stage').exists()).toBe(true)
    vi.mocked(HTMLCanvasElement.prototype.toDataURL).mockReturnValueOnce('data:new-cover')
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()

    expect(mocks.updateBook).toHaveBeenCalledWith('book-1', { cover: 'data:new-cover' })
    expect(mocks.store.photoEdit).toBeNull()
    expect(mocks.store.view).toBe('library')
    expect(mocks.store.activeBookId).toBe('book-1')
  })

  it('updates an existing book photo from the scanner gallery and reopens its sheet', async () => {
    mocks.store.photoEdit = { bookId: 'book-1', side: 'back' }
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()

    const fileInput = wrapper.find('input[type="file"]')
    Object.defineProperty(fileInput.element, 'files', {
      configurable: true,
      value: [new File(['photo'], 'back.jpg', { type: 'image/jpeg' })],
    })
    await wrapper.find('.scan__side').trigger('click')
    await fileInput.trigger('change')
    await flushPromises()
    expect(wrapper.find('.crop__stage').exists()).toBe(true)
    vi.mocked(HTMLCanvasElement.prototype.toDataURL).mockReturnValueOnce('data:new-back')
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()

    expect(mocks.updateBook).toHaveBeenCalledWith('book-1', { coverBack: 'data:new-back' })
    expect(mocks.store.photoEdit).toBeNull()
    expect(mocks.store.view).toBe('library')
    expect(mocks.store.activeBookId).toBe('book-1')
  })

  it('returns to the book sheet unchanged when the photo scanner is closed', async () => {
    mocks.store.photoEdit = { bookId: 'book-1', side: 'spine' }
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()

    expect(wrapper.find('.scan__hint').text()).toContain(i18n.global.t('scan.hint'))
    await wrapper.find('.scan__close').trigger('click')
    await flushPromises()

    expect(mocks.updateBook).not.toHaveBeenCalled()
    expect(mocks.store.photoEdit).toBeNull()
    expect(mocks.store.view).toBe('library')
    expect(mocks.store.activeBookId).toBe('book-1')
  })

  it('opens the full search from confirm and applies the picked metadata', async () => {
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()
    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()

    const remote = 'https://covers.openlibrary.org/b/id/42-L.jpg'
    mocks.toISBN13.mockReturnValue('9780140449136')
    mocks.lookupByISBN.mockResolvedValue({
      title: 'Идиот',
      author: 'Фёдор Достоевский',
      cover: remote,
    })
    const find = wrapper.findAll('button').find((b) => b.text() === i18n.global.t('scan.findBook'))
    await find?.trigger('click')
    await flushPromises()
    expect(wrapper.find('.scan__search').exists()).toBe(true)

    await wrapper.find('.scan__search-input').setValue('9780140449136')
    await wrapper.find('.scan__search-form').trigger('submit')
    await flushPromises()
    expect(mocks.lookupByISBN).toHaveBeenCalledWith('9780140449136')

    await wrapper.find('.scan__result').trigger('click')
    await flushPromises()
    expect(mocks.downloadCover).toHaveBeenCalledWith(remote)
    expect(wrapper.find('.scan__fields').exists()).toBe(true)
    const book = wrapper.findComponent({ name: 'Book3D' })
    expect(book.props('spine')).toBe('data:image/jpeg;base64,shot')
    expect(book.props('cover')).toBe('data:image/jpeg;base64,cached-cover')

    const save = wrapper
      .findAll('button')
      .find((b) => b.text() === i18n.global.t('scan.addToShelf'))
    await save?.trigger('click')
    await flushPromises()
    expect(mocks.addBook).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Идиот',
        author: 'Фёдор Достоевский',
        cover: 'data:image/jpeg;base64,cached-cover',
      }),
    )
  })

  it('returns to the confirm screen when search is cancelled there', async () => {
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()
    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()
    await wrapper.find('.scan__fields input').setValue('Идиот')
    const cameraCalls = mocks.openCamera.mock.calls.length

    const find = wrapper.findAll('button').find((b) => b.text() === i18n.global.t('scan.findBook'))
    await find?.trigger('click')
    await flushPromises()
    expect(wrapper.find('.scan__search').exists()).toBe(true)

    await wrapper.find('.scan__search-close').trigger('click')
    await flushPromises()
    expect(wrapper.find('.scan__search').exists()).toBe(false)
    expect(wrapper.find('.scan__fields').exists()).toBe(true)
    expect((wrapper.find('.scan__fields input').element as HTMLInputElement).value).toBe('Идиот')
    expect(wrapper.findComponent({ name: 'Book3D' }).props('spine')).toBe(
      'data:image/jpeg;base64,shot',
    )
    expect(mocks.openCamera).toHaveBeenCalledTimes(cameraCalls)
  })

  it('recognizes the spine title, looks up a cover online and uses the photo aspect', async () => {
    mocks.recognizeSpine.mockResolvedValue({
      title: 'Идиот',
      author: 'Фёдор Достоевский',
      text: 'Фёдор Достоевский Идиот',
      confidence: 0.95,
    })
    const remote = 'https://covers.openlibrary.org/b/id/77-L.jpg'
    mocks.searchBooks.mockResolvedValue([
      { title: 'Идиот', author: 'Фёдор Достоевский', cover: remote, source: 'openlibrary' },
    ])
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()
    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()

    expect(mocks.recognizeSpine).toHaveBeenCalledTimes(1)
    expect(mocks.searchBooks).toHaveBeenCalledWith('Идиот Фёдор Достоевский')
    expect(mocks.downloadCover).toHaveBeenCalledWith(remote)
    const book = wrapper.findComponent({ name: 'Book3D' })
    expect(book.props('cover')).toBe('data:image/jpeg;base64,cached-cover')
    // The aimed live outline is 12/96 x 60/72 of a 640x480 photo = 80 x 400 px;
    // its aspect sets the physical thickness instead of the 36 mm default, and
    // quadSize must not multiply the aspect by the photo shape a second time.
    const size = book.props('size') as { width: number; height: number; thickness: number }
    expect(size).toBeDefined()
    expect(size.thickness).toBe(Math.round(200 * (80 / 400)))
    const fields = wrapper.findAll('.scan__fields input')
    expect((fields[0].element as HTMLInputElement).value).toBe('Идиот')
    expect((fields[1].element as HTMLInputElement).value).toBe('Фёдор Достоевский')

    const save = wrapper
      .findAll('button')
      .find((b) => b.text() === i18n.global.t('scan.addToShelf'))
    await save?.trigger('click')
    await flushPromises()
    expect(mocks.addBook).toHaveBeenCalledWith(expect.objectContaining({ size }))
  })

  it('uses an ISBN read by OCR for an exact lookup before free-text search', async () => {
    mocks.recognizeSpine.mockResolvedValue({
      title: 'Идиот',
      author: '',
      text: 'ISBN 978-5-17-118903-7 Идиот',
      confidence: 0.9,
    })
    const remote = 'https://covers.openlibrary.org/b/id/55-L.jpg'
    mocks.lookupByISBN.mockResolvedValue({
      title: 'Идиот',
      author: 'Фёдор Достоевский',
      cover: remote,
      source: 'openlibrary',
    })
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()
    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()

    expect(mocks.lookupByISBN).toHaveBeenCalledWith('9785171189037')
    expect(mocks.searchBooks).not.toHaveBeenCalled()
    expect(mocks.downloadCover).toHaveBeenCalledWith(remote)
    const fields = wrapper.findAll('.scan__fields input')
    expect((fields[0].element as HTMLInputElement).value).toBe('Идиот')
    expect((fields[1].element as HTMLInputElement).value).toBe('Фёдор Достоевский')
  })

  it('keeps the normalized photo and fills recognized text when nothing is found online', async () => {
    mocks.recognizeSpine.mockResolvedValue({
      title: 'Лучшая версия себя',
      author: 'Маршалл Голдсмит',
      text: 'Маршалл Голдсмит Лучшая версия себя',
      confidence: 0.9,
    })
    mocks.searchBooks.mockResolvedValue([])
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()
    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()

    expect(mocks.downloadCover).not.toHaveBeenCalled()
    const book = wrapper.findComponent({ name: 'Book3D' })
    expect(book.props('cover')).toBeUndefined()
    expect(book.props('spine')).toBe('data:image/jpeg;base64,shot')
    expect(wrapper.find('.scan__message').text()).toBe(i18n.global.t('scan.notFoundPhoto'))
    const fields = wrapper.findAll('.scan__fields input')
    expect((fields[0].element as HTMLInputElement).value).toBe('Лучшая версия себя')
    expect((fields[1].element as HTMLInputElement).value).toBe('Маршалл Голдсмит')
  })

  it('retries with the title-only query when the full query returns an unrelated book', async () => {
    mocks.recognizeSpine.mockResolvedValue({
      title: 'Идиот',
      author: 'Фёдор Достоевский',
      text: 'Фёдор Достоевский Идиот',
      confidence: 0.95,
    })
    const remote = 'https://covers.openlibrary.org/b/id/99-L.jpg'
    mocks.searchBooks
      .mockResolvedValueOnce([
        {
          title: 'Солярис',
          author: 'Станислав Лем',
          cover: 'https://covers.openlibrary.org/b/id/wrong-L.jpg',
          source: 'openlibrary',
        },
      ])
      .mockResolvedValue([
        { title: 'Идиот', author: 'Фёдор Достоевский', cover: remote, source: 'openlibrary' },
      ])
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()
    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()

    expect(mocks.searchBooks).toHaveBeenNthCalledWith(1, 'Идиот Фёдор Достоевский')
    expect(mocks.searchBooks).toHaveBeenNthCalledWith(2, 'Идиот')
    expect(mocks.downloadCover).toHaveBeenCalledWith(remote)
    const fields = wrapper.findAll('.scan__fields input')
    expect((fields[0].element as HTMLInputElement).value).toBe('Идиот')
    expect((fields[1].element as HTMLInputElement).value).toBe('Фёдор Достоевский')
  })

  it('shows candidates without autofilling when no result matches the recognized title', async () => {
    mocks.recognizeSpine.mockResolvedValue({
      title: 'Идиот',
      author: 'Фёдор Достоевский',
      text: 'Фёдор Достоевский Идиот',
      confidence: 0.95,
    })
    mocks.searchBooks.mockResolvedValue([
      {
        title: 'Солярис',
        author: 'Станислав Лем',
        cover: 'https://covers.openlibrary.org/b/id/wrong-L.jpg',
        source: 'openlibrary',
      },
    ])
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()
    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()

    expect(mocks.downloadCover).not.toHaveBeenCalled()
    const fields = wrapper.findAll('.scan__fields input')
    expect((fields[0].element as HTMLInputElement).value).toBe('Идиот')
    expect((fields[1].element as HTMLInputElement).value).toBe('Фёдор Достоевский')
    expect(wrapper.find('.scan__message').text()).toBe(i18n.global.t('scan.chooseMatch'))
    expect(wrapper.find('.scan__result').text()).toContain('Солярис')
  })

  it('shows a manual-entry hint when the title cannot be recognized', async () => {
    mocks.recognizeSpine.mockResolvedValue(null)
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()
    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()

    expect(mocks.searchBooks).not.toHaveBeenCalled()
    expect(wrapper.find('.scan__message').text()).toBe(i18n.global.t('scan.recognizeFailed'))
  })
})

describe('ScanView external search', () => {
  it('shows a starter list as soon as the search screen opens', async () => {
    mocks.browseBooks.mockResolvedValue([
      {
        title: 'Атомные привычки',
        author: 'Джеймс Клир',
        cover: 'https://covers.openlibrary.org/b/id/12539702-L.jpg',
        source: 'openlibrary',
      },
    ])
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()

    await wrapper.find('.scan__side--right').trigger('click')
    await flushPromises()

    expect(wrapper.find('.scan__browse-title').text()).toBe(i18n.global.t('scan.browseTitle'))
    expect(wrapper.find('.scan__result').text()).toContain('Атомные привычки')
    expect(mocks.searchBooks).not.toHaveBeenCalled()
  })

  it('finds a book by title from capture, picks a result and adds it without a spine', async () => {
    const remote = 'https://covers.openlibrary.org/b/id/88-L.jpg'
    mocks.searchBooks.mockResolvedValue([
      {
        title: 'Идиот',
        author: 'Фёдор Достоевский',
        pages: 640,
        cover: remote,
        source: 'openlibrary',
      },
    ])
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()

    const find = wrapper.find('.scan__side--right')
    expect(find.text()).toBe(i18n.global.t('scan.find'))
    await find.trigger('click')
    await flushPromises()
    // The search stays a modal over the live capture instead of replacing it.
    expect(wrapper.find('.scan__search-modal .scan__search').exists()).toBe(true)
    expect(wrapper.find('.scan__stage').exists()).toBe(true)

    await wrapper.find('.scan__search-input').setValue('Идиот')
    await wrapper.find('.scan__search-form').trigger('submit')
    await flushPromises()

    expect(mocks.searchBooks).toHaveBeenCalledWith('Идиот')
    const result = wrapper.find('.scan__result')
    expect(result.text()).toContain('Идиот')
    expect(result.text()).toContain(i18n.global.t('scan.sources.openlibrary'))

    await result.trigger('click')
    await flushPromises()
    expect(wrapper.find('.scan__fields').exists()).toBe(true)
    const fields = wrapper.findAll('.scan__fields input')
    expect((fields[0].element as HTMLInputElement).value).toBe('Идиот')
    expect((fields[1].element as HTMLInputElement).value).toBe('Фёдор Достоевский')
    const book = wrapper.findComponent({ name: 'Book3D' })
    expect(book.props('spine')).toBeUndefined()
    expect(book.props('cover')).toBe('data:image/jpeg;base64,cached-cover')
    expect(mocks.downloadCover).toHaveBeenCalledWith(remote)

    const save = wrapper
      .findAll('button')
      .find((b) => b.text() === i18n.global.t('scan.addToShelf'))
    await save?.trigger('click')
    await flushPromises()
    expect(mocks.addBook).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Идиот',
        author: 'Фёдор Достоевский',
        cover: 'data:image/jpeg;base64,cached-cover',
      }),
    )
    expect(mocks.addBook.mock.calls[0][0].spine).toBeUndefined()
    // 640 pages drive the thickness instead of the default 36 mm.
    expect(mocks.addBook.mock.calls[0][0].size).toEqual({
      width: 132,
      height: 200,
      thickness: Math.round(2 + 640 * 0.055),
    })
  })

  it('looks up an ISBN through the catalog lookup and shows an empty-result hint', async () => {
    mocks.toISBN13.mockReturnValueOnce('9780140449136')
    mocks.lookupByISBN.mockResolvedValueOnce({
      title: 'Преступление и наказание',
      author: 'Фёдор Достоевский',
      source: 'archive',
    })
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()

    await wrapper.find('.scan__side--right').trigger('click')
    await wrapper.find('.scan__search-input').setValue('978-0-14-044913-6')
    await wrapper.find('.scan__search-form').trigger('submit')
    await flushPromises()

    expect(mocks.lookupByISBN).toHaveBeenCalledWith('978-0-14-044913-6')
    expect(mocks.searchBooks).not.toHaveBeenCalled()
    expect(wrapper.find('.scan__result').text()).toContain('Преступление и наказание')

    await wrapper.find('.scan__search-input').setValue('Несуществующая книга')
    await wrapper.find('.scan__search-form').trigger('submit')
    await flushPromises()
    expect(mocks.searchBooks).toHaveBeenCalledWith('Несуществующая книга')
    expect(wrapper.find('.scan__message').text()).toBe(i18n.global.t('scan.notFound'))
  })

  it('returns to the camera when the search is cancelled', async () => {
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()
    const before = mocks.openCamera.mock.calls.length

    await wrapper.find('.scan__side--right').trigger('click')
    await flushPromises()
    await wrapper.find('.scan__search-close').trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    await flushPromises()

    expect(wrapper.find('.scan__search').exists()).toBe(false)
    expect(wrapper.find('.scan__shutter').exists()).toBe(true)
    expect(mocks.openCamera).toHaveBeenCalledTimes(before + 1)
  })

  it('syncs system-bar contrast for capture, search modal, confirm and cleanup', async () => {
    const wrapper = await mountScan()
    await vi.advanceTimersByTimeAsync(750)
    await flushPromises()
    expect(mocks.syncScanBars).toHaveBeenLastCalledWith(true)

    await wrapper.find('.scan__side--right').trigger('click')
    await flushPromises()
    expect(mocks.syncScanBars).toHaveBeenLastCalledWith(false)

    await wrapper.find('.scan__search-close').trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    await flushPromises()
    expect(mocks.syncScanBars).toHaveBeenLastCalledWith(true)

    await wrapper.find('.scan__shutter').trigger('click')
    await flushPromises()
    await wrapper.find('.crop__confirm').trigger('click')
    await flushPromises()
    await nextTick()
    expect(mocks.syncScanBars).toHaveBeenLastCalledWith(false)

    wrapper.unmount()
    expect(mocks.restoreThemeBars).toHaveBeenCalled()
  })
})

describe('ScanView capture framing CSS', () => {
  const css = readFileSync(resolve('src/style.css'), 'utf8')
  const rule = (selector: string) =>
    css.match(
      new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{[\\s\\S]*?\\n\\}`),
    )?.[0] ?? ''

  it('keeps the guide frame above the capture hint instead of overlapping it', () => {
    const frame = rule('.scan__frame')
    // The scanner is full-bleed now: offset the guide by the status-bar inset
    // so its top edge stays below the side picker instead of sliding under it.
    expect(frame).toContain('top: calc(var(--safe-top) + 9%)')
    expect(frame).toContain('bottom: calc(172px + var(--safe-bottom))')
    expect(frame).not.toContain('height: 76%')
    expect(rule('.scan__hint')).toContain('bottom: calc(126px + var(--safe-bottom))')
  })

  it('keeps the cover guide smaller too and clear of the hint', () => {
    expect(rule('.scan__frame')).toContain('width: min(32%, 150px)')
    const cover = rule('.scan__frame--cover')
    expect(cover).toContain('bottom: auto')
    expect(cover).toContain('height: min(55%, calc(100% - 200px))')
  })

  it('paints the scanner behind a transparent status bar while keeping controls below it', () => {
    const scanShell = rule('.app:has(.scan)')
    expect(scanShell).toContain('padding-top: 0')
    expect(scanShell).toContain('background: #14100d')
    expect(rule('.app')).toContain('padding-top: var(--safe-top)')
    expect(rule('.scan__close')).toContain('top: calc(14px + var(--safe-top))')
    expect(rule('.scan__kinds')).toContain('top: calc(18px + var(--safe-top))')
  })
})
