import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '../i18n'
import { ACCENTS, THEME_PRESETS } from '../theme'
import { resetStoreForTests, store } from '../store'
import { appVersion, releasesUrl, update } from '../update'
import ProfileView from './ProfileView.vue'

beforeEach(() => {
  resetStoreForTests()
  localStorage.clear()
  document.documentElement.className = ''
  document.documentElement.removeAttribute('style')
  update.status = 'idle'
  update.busy = false
  update.latest = ''
  update.url = releasesUrl
  update.apkUrl = ''
  update.dl = 'idle'
  update.progress = 0
  update.apkPath = ''
  update.checkedAt = null
})

afterEach(() => {
  resetStoreForTests()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('ProfileView detection model', () => {
  it('offers quality, balanced, speed and Sivu with Sivu selected by default', () => {
    const wrapper = mount(ProfileView, { global: { plugins: [i18n] } })
    const headings = wrapper.findAll('h2').map((h) => h.text())
    expect(headings).toContain(i18n.global.t('profile.detectModel'))
    const buttons = wrapper.findAll('.segmented')[2].findAll('button')
    expect(buttons.map((b) => b.text())).toEqual(['Качество', 'Баланс', 'Скорость', 'Sivu'])
    expect(buttons[3].classes()).toContain('active')
  })

  it('switches the detection model when the user taps a profile', async () => {
    const wrapper = mount(ProfileView, { global: { plugins: [i18n] } })
    const buttons = wrapper.findAll('.segmented')[2].findAll('button')
    await buttons[0].trigger('click')
    expect(store.settings.detectModel).toBe('quality')
    expect(buttons[0].classes()).toContain('active')
    await buttons[2].trigger('click')
    expect(store.settings.detectModel).toBe('speed')
    expect(buttons[2].classes()).toContain('active')
    await buttons[3].trigger('click')
    await flushPromises()
    expect(store.settings.detectModel).toBe('sivu')
    expect(buttons[3].classes()).toContain('active')
  })
})

describe('ProfileView dev tools', () => {
  it('fills the library with demo data from the dev button', async () => {
    const wrapper = mount(ProfileView, { global: { plugins: [i18n] } })
    const section = wrapper.find('.profile__dev')
    expect(section.exists()).toBe(true)

    const button = section.find('button')
    expect(button.text()).toBe('Заполнить тестовыми данными')
    await button.trigger('click')
    await flushPromises()

    expect(store.books).toHaveLength(40)
    expect(store.toast).toBe(i18n.global.t('profile.demoFilled'))
    wrapper.unmount()
  })

  it('hides the dev section outside development builds', () => {
    vi.stubEnv('DEV', false)
    try {
      const wrapper = mount(ProfileView, { global: { plugins: [i18n] } })
      expect(wrapper.find('.profile__dev').exists()).toBe(false)
      expect(wrapper.text()).not.toContain('Заполнить тестовыми данными')
      wrapper.unmount()
    } finally {
      vi.unstubAllEnvs()
    }
  })
})

describe('ProfileView quality settings', () => {
  it('offers four graphics and cover quality tiers, medium by default', () => {
    const wrapper = mount(ProfileView, { global: { plugins: [i18n] } })
    const headings = wrapper.findAll('h2').map((h) => h.text())
    expect(headings).toContain(i18n.global.t('profile.renderQuality'))
    expect(headings).toContain(i18n.global.t('profile.coverQuality'))
    const renderButtons = wrapper.findAll('.segmented')[3].findAll('button')
    const coverButtons = wrapper.findAll('.segmented')[4].findAll('button')
    expect(renderButtons.map((b) => b.text())).toEqual(['Низкое', 'Среднее', 'Высокое', 'Ультра'])
    expect(coverButtons.map((b) => b.text())).toEqual(['Низкое', 'Среднее', 'Высокое', 'Ультра'])
    expect(renderButtons[1].classes()).toContain('active')
    expect(coverButtons[1].classes()).toContain('active')
  })

  it('persists graphics and cover quality selections', async () => {
    const wrapper = mount(ProfileView, { global: { plugins: [i18n] } })
    const renderButtons = wrapper.findAll('.segmented')[3].findAll('button')
    const coverButtons = wrapper.findAll('.segmented')[4].findAll('button')
    await renderButtons[3].trigger('click')
    await coverButtons[0].trigger('click')
    expect(store.settings.renderQuality).toBe('ultra')
    expect(store.settings.coverQuality).toBe('low')
    expect(renderButtons[3].classes()).toContain('active')
    expect(coverButtons[0].classes()).toContain('active')
  })
})

describe('ProfileView updates section', () => {
  it('shows the app version and lets the user check for updates', async () => {
    const fetchFn = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        tag_name: 'v99.0.0',
        html_url: 'https://example.test/rel',
        assets: [
          { name: 'sivu-v99.0.0.apk', browser_download_url: 'https://example.test/sivu.apk' },
        ],
      }),
    }))
    vi.stubGlobal('fetch', fetchFn)
    const wrapper = mount(ProfileView, { global: { plugins: [i18n] } })
    expect(wrapper.text()).toContain(`Версия ${appVersion}`)
    expect(wrapper.text()).toContain(`Sivu ${appVersion}`)

    const section = wrapper.find('.profile__updates')
    const check = section.findAll('button').find((b) => b.text() === 'Проверить')
    expect(check).toBeDefined()
    await check?.trigger('click')
    await flushPromises()

    expect(fetchFn).toHaveBeenCalled()
    expect(section.text()).toContain('Доступна 99.0.0')
    expect(section.text()).toContain('Скачать и установить')
    wrapper.unmount()
  })
})

describe('ProfileView appearance settings', () => {
  it('offers theme modes, five color presets and eight accents, light/warm/burgundy by default', () => {
    const wrapper = mount(ProfileView, { global: { plugins: [i18n] } })
    const headings = wrapper.findAll('h2').map((h) => h.text())
    expect(headings).toContain(i18n.global.t('profile.appearance'))

    const modeButtons = wrapper.findAll('.segmented')[0].findAll('button')
    expect(modeButtons.map((b) => b.text())).toEqual(['Тёмная', 'Система', 'Светлая'])
    expect(modeButtons[2].classes()).toContain('active')

    const presets = wrapper.findAll('.theme-preset')
    expect(presets).toHaveLength(5)
    expect(presets[0].classes()).toContain('theme-preset--active')
    expect(wrapper.findAll('.theme-accent')).toHaveLength(8)
    expect(wrapper.findAll('.theme-accent')[0].classes()).toContain('theme-accent--active')
  })

  it('switches the theme mode and applies it to the document root', async () => {
    const wrapper = mount(ProfileView, { global: { plugins: [i18n] } })
    const dark = wrapper.findAll('.segmented')[0].findAll('button')[0]
    await dark.trigger('click')
    await flushPromises()

    expect(store.settings.themeMode).toBe('dark')
    expect(document.documentElement.classList.contains('light')).toBe(false)
    expect(wrapper.findAll('.segmented')[0].findAll('button')[0].classes()).toContain('active')
  })

  it('selects a color preset together with its accent', async () => {
    const wrapper = mount(ProfileView, { global: { plugins: [i18n] } })
    const nord = wrapper.findAll('.theme-preset')[2]
    await nord.trigger('click')
    await flushPromises()

    expect(store.settings.preset).toBe('nord')
    expect(store.settings.accent).toBe('cyan')
    expect(document.documentElement.style.getPropertyValue('--color-app-bg')).toBe(
      THEME_PRESETS.nord.light['--color-app-bg'],
    )
    expect(wrapper.findAll('.theme-preset')[2].classes()).toContain('theme-preset--active')
  })

  it('changes the accent color and writes its CSS variable', async () => {
    const wrapper = mount(ProfileView, { global: { plugins: [i18n] } })
    const emerald = wrapper.findAll('.theme-accent')[4]
    await emerald.trigger('click')
    await flushPromises()

    expect(store.settings.accent).toBe('emerald')
    expect(document.documentElement.style.getPropertyValue('--color-accent')).toBe(
      ACCENTS.emerald.value,
    )
    expect(wrapper.findAll('.theme-accent')[4].classes()).toContain('theme-accent--active')
  })
})
