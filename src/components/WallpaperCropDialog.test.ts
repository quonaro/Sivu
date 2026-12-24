import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '../i18n'
import WallpaperCropDialog from './WallpaperCropDialog.vue'

const mounted: VueWrapper[] = []

afterEach(() => {
  while (mounted.length) mounted.pop()?.unmount()
  document.body.innerHTML = ''
  document.documentElement.style.overflow = ''
  document.body.style.overflow = ''
  vi.restoreAllMocks()
})

describe('WallpaperCropDialog', () => {
  it('shows the crop preview and emits a cropped data URL on apply', async () => {
    const drawImage = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
      imageSmoothingQuality: 'low',
    } as never)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/jpeg;base64,cropped',
    )

    const wrapper = mount(WallpaperCropDialog, {
      props: { open: true, src: 'data:image/png;base64,source' },
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    mounted.push(wrapper)
    await flushPromises()

    const frame = document.body.querySelector('.wallpaper-crop__frame') as HTMLElement
    frame.getBoundingClientRect = () =>
      ({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: 300,
        bottom: 400,
        width: 300,
        height: 400,
        toJSON: () => ({}),
      }) as DOMRect

    const img = document.body.querySelector('.wallpaper-crop__image') as HTMLImageElement
    Object.defineProperty(img, 'naturalWidth', { value: 3000, configurable: true })
    Object.defineProperty(img, 'naturalHeight', { value: 2000, configurable: true })
    img.dispatchEvent(new Event('load'))
    await flushPromises()

    const preview = document.body.querySelector('.wallpaper-crop__preview-bg') as HTMLElement
    expect(preview.style.backgroundImage).toContain('data:image/png;base64,source')

    const applyButton = [...document.body.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Применить',
    ) as HTMLButtonElement
    expect(applyButton.disabled).toBe(false)
    applyButton.click()
    await flushPromises()

    expect(drawImage).toHaveBeenCalledWith(img, 750, 0, 1500, 2000, 0, 0, 1080, 1440)
    expect(wrapper.emitted('confirm')?.[0]).toEqual(['data:image/jpeg;base64,cropped'])
  })

  it('shows an error when the image cannot be decoded', async () => {
    const wrapper = mount(WallpaperCropDialog, {
      props: { open: true, src: 'data:image/png;base64,bad' },
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    mounted.push(wrapper)
    await flushPromises()

    const img = document.body.querySelector('.wallpaper-crop__image') as HTMLImageElement
    img.dispatchEvent(new Event('error'))
    await flushPromises()

    expect(document.body.querySelector('.wallpaper-crop__error')?.textContent).toContain(
      'Не удалось открыть изображение',
    )
    const applyButton = [...document.body.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Применить',
    ) as HTMLButtonElement
    expect(applyButton.disabled).toBe(true)
  })
})
