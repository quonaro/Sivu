import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { i18n } from '../i18n'
import AddFab from './AddFab.vue'

const mounted: VueWrapper[] = []

function mountFab(): VueWrapper {
  const wrapper = mount(AddFab, {
    global: { plugins: [i18n] },
    attachTo: document.body,
  })
  mounted.push(wrapper)
  return wrapper
}

function trigger(): HTMLButtonElement {
  const button = document.body.querySelector<HTMLButtonElement>('.add-fab__button')
  if (!button) throw new Error('Expected the add button')
  return button
}

function items(): HTMLButtonElement[] {
  return [...document.body.querySelectorAll<HTMLButtonElement>('.add-fab__item')]
}

async function menuGone(): Promise<boolean> {
  await flushPromises()
  await new Promise((done) => setTimeout(done, 30))
  return document.body.querySelector('.add-fab__menu') === null
}

afterEach(() => {
  while (mounted.length) mounted.pop()?.unmount()
  document.body.innerHTML = ''
})

describe('AddFab', () => {
  it('renders an icon-only button and keeps the menu closed until tapped', async () => {
    mountFab()
    await flushPromises()
    const button = trigger()
    expect(button.textContent?.trim()).toBe('')
    expect(button.querySelector('.icon')).not.toBeNull()
    expect(button.getAttribute('aria-haspopup')).toBe('menu')
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(button.getAttribute('aria-label')).toBe('Добавить книгу, полку или шкаф')
    expect(document.body.querySelector('.add-fab__menu')).toBeNull()
  })

  it('opens a context menu with the three creation actions', async () => {
    mountFab()
    await flushPromises()
    trigger().click()
    await flushPromises()

    expect(trigger().getAttribute('aria-expanded')).toBe('true')
    const menu = document.body.querySelector('.add-fab__menu')
    expect(menu?.getAttribute('role')).toBe('menu')
    expect(items().map((item) => item.textContent?.trim())).toEqual([
      'Новая книга',
      'Новая полка',
      'Новый шкаф',
    ])
    expect(items().every((item) => item.getAttribute('role') === 'menuitem')).toBe(true)
    const icons = items().map((item) => item.querySelector('.icon')?.innerHTML ?? '')
    expect(icons.every(Boolean)).toBe(true)
    expect(new Set(icons).size).toBe(3)
  })

  it.each([
    ['Новая книга', 'new-book'],
    ['Новая полка', 'new-shelf'],
    ['Новый шкаф', 'new-cabinet'],
  ] as const)('emits %s from the menu and closes it', async (label, event) => {
    const wrapper = mountFab()
    await flushPromises()
    trigger().click()
    await flushPromises()
    const item = items().find((button) => button.textContent?.includes(label))
    if (!item) throw new Error(`Missing menu item ${label}`)

    item.click()
    await flushPromises()

    expect(wrapper.emitted(event)).toHaveLength(1)
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    expect(await menuGone()).toBe(true)
  })

  it('closes when tapping outside or pressing Escape', async () => {
    mountFab()
    await flushPromises()
    trigger().click()
    await flushPromises()
    expect(document.body.querySelector('.add-fab__menu')).not.toBeNull()

    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await flushPromises()
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    expect(await menuGone()).toBe(true)

    trigger().click()
    await flushPromises()
    expect(document.body.querySelector('.add-fab__menu')).not.toBeNull()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))
    await flushPromises()
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(trigger())
    expect(await menuGone()).toBe(true)
  })

  it('toggles closed when tapping the button again', async () => {
    mountFab()
    await flushPromises()
    const button = trigger()
    button.click()
    await flushPromises()
    expect(document.body.querySelector('.add-fab__menu')).not.toBeNull()

    button.click()
    await flushPromises()
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    expect(await menuGone()).toBe(true)
  })

  it('floats at the bottom right and rotates the plus into a close mark', () => {
    const css = readFileSync(resolve('src/style.css'), 'utf8')
    const rule = css.match(/\.add-fab \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(rule).toContain('position: fixed')
    expect(rule).toContain('right: calc(16px + var(--safe-right))')
    expect(rule).toContain('bottom: calc(84px + var(--safe-bottom))')
    expect(css).toMatch(/\.add-fab--open \.add-fab__icon \{[^}]*rotate\(45deg\)/)
  })
})
