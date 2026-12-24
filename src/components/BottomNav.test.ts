import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { i18n } from '../i18n'
import { resetStoreForTests, store } from '../store'
import { update } from '../update'
import BottomNav from './BottomNav.vue'

const mounted: VueWrapper[] = []

function mountNav(): VueWrapper {
  const wrapper = mount(BottomNav, {
    global: { plugins: [i18n] },
    attachTo: document.body,
  })
  mounted.push(wrapper)
  return wrapper
}

afterEach(() => {
  while (mounted.length) mounted.pop()?.unmount()
  document.body.innerHTML = ''
  resetStoreForTests()
  update.status = 'idle'
})

describe('BottomNav', () => {
  it('renders icon-only tabs with accessible labels', () => {
    const wrapper = mountNav()
    const buttons = wrapper.findAll('.tabbar__item')

    expect(buttons).toHaveLength(3)
    expect(buttons.map((button) => button.attributes('aria-label'))).toEqual([
      'Библиотека',
      'Статистика',
      'Профиль',
    ])
    expect(buttons.every((button) => button.text().trim() === '')).toBe(true)
    expect(buttons.every((button) => button.find('.icon').exists())).toBe(true)
    expect(wrapper.find('.tabbar__badge').exists()).toBe(true)
    expect(wrapper.find('.tabbar__hump path').attributes('d')).toBe(
      'M0 38V16C28 16 52 0 72 0s44 16 72 16v22Z',
    )
  })

  it('marks the active tab and switches views from the icon buttons', async () => {
    const wrapper = mountNav()
    const nav = wrapper.element as HTMLElement

    expect(wrapper.find('.tabbar__item--active').attributes('aria-label')).toBe('Библиотека')
    expect(wrapper.find('[aria-current="page"]').attributes('aria-label')).toBe('Библиотека')
    expect(nav.style.getPropertyValue('--active-index')).toBe('0')
    expect(nav.style.getPropertyValue('--tabs')).toBe('3')

    await wrapper.findAll('.tabbar__item')[1].trigger('click')
    expect(store.view).toBe('stats')
    expect(wrapper.find('.tabbar__item--active').attributes('aria-label')).toBe('Статистика')
    expect(nav.style.getPropertyValue('--active-index')).toBe('1')

    await wrapper.findAll('.tabbar__item')[2].trigger('click')
    expect(store.view).toBe('profile')
    expect(wrapper.find('.tabbar__item--active').attributes('aria-label')).toBe('Профиль')
    expect(nav.style.getPropertyValue('--active-index')).toBe('2')
  })

  it('shows a dot and an update label on the Profile tab when an update is available', () => {
    const wrapper = mountNav()
    expect(wrapper.find('[data-testid="update-dot"]').exists()).toBe(false)
    expect(wrapper.findAll('.tabbar__item')[2].attributes('aria-label')).toBe('Профиль')

    update.status = 'available'
    return wrapper.vm.$nextTick().then(() => {
      expect(wrapper.find('[data-testid="update-dot"]').exists()).toBe(true)
      expect(wrapper.findAll('.tabbar__item')[2].attributes('aria-label')).toBe(
        i18n.global.t('nav.profileUpdate'),
      )
    })
  })

  it('animates the hump swim and badge bloom, with a reduced-motion fallback', () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    const rule = (selector: string) =>
      css.match(
        new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{[\\s\\S]*?\\n\\}`),
      )?.[0] ?? ''

    const tabbar = rule('.tabbar')
    expect(tabbar).toContain('--bar-h: 46px')
    expect(tabbar).toContain('--bubble: 46px')
    expect(tabbar).toContain('--bubble-rise: 12px')
    expect(tabbar).toContain('--hump-rise: 16px')
    expect(tabbar).toContain('height: calc(var(--bar-h) + var(--safe-bottom))')

    const hump = rule('.tabbar__hump')
    expect(hump).toContain('transform: translateX(calc(var(--active-index) * 100%))')
    expect(hump).toContain('transition: transform var(--swim-dur) var(--swim-ease)')

    const activeBadge = rule('.tabbar__item--active .tabbar__badge')
    expect(activeBadge).toContain('transform: translateY(calc(-1 * var(--bubble-rise))) scale(1)')
    expect(activeBadge).toContain('transition:')

    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.tabbar__hump,[\s\S]*?transition: none;/,
    )
  })
})
