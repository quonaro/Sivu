import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '../i18n'
import PhotoCropDialog from './PhotoCropDialog.vue'

const mocks = vi.hoisted(() => ({
  syncCropBars: vi.fn(),
  restoreThemeBars: vi.fn(),
}))
vi.mock('../theme', () => ({
  syncCropBars: mocks.syncCropBars,
  restoreThemeBars: mocks.restoreThemeBars,
}))
vi.mock('../store', () => ({
  store: { settings: { detectModel: 'balanced' } },
}))
vi.mock('../scanCropDetect', () => ({ detectForPhoto: vi.fn(async () => null) }))

function mountDialog(open = false) {
  return mount(PhotoCropDialog, {
    props: { open, photo: '' },
    global: { plugins: [i18n] },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('PhotoCropDialog system bars', () => {
  it('forces dark editor bars while open and restores the theme after closing', async () => {
    const wrapper = mountDialog()
    expect(mocks.syncCropBars).not.toHaveBeenCalled()
    expect(mocks.restoreThemeBars).not.toHaveBeenCalled()

    await wrapper.setProps({ open: true })
    expect(mocks.syncCropBars).toHaveBeenCalledTimes(1)

    await wrapper.setProps({ open: false })
    expect(mocks.restoreThemeBars).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('reasserts dark bars on resize while open', async () => {
    const wrapper = mountDialog(true)
    expect(mocks.syncCropBars).toHaveBeenCalledTimes(1)

    window.dispatchEvent(new Event('resize'))
    expect(mocks.syncCropBars).toHaveBeenCalledTimes(2)

    await wrapper.setProps({ open: false })
    window.dispatchEvent(new Event('resize'))
    expect(mocks.restoreThemeBars).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('restores the theme bars if unmounted while open', () => {
    const wrapper = mountDialog(true)
    wrapper.unmount()
    expect(mocks.restoreThemeBars).toHaveBeenCalledTimes(1)
  })
})
