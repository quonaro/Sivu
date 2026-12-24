import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { i18n } from '../i18n'
import type { Metadata } from '../metadata'
import ScanConfirmPanel from './ScanConfirmPanel.vue'

function mountPanel(results: Metadata[]) {
  return mount(ScanConfirmPanel, {
    props: {
      title: '',
      author: '',
      pages: undefined,
      status: 'want',
      results,
      lookupMessage: '',
      formError: false,
      canSave: false,
    },
    global: { plugins: [i18n] },
  })
}

describe('ScanConfirmPanel', () => {
  it('does not show the ISBN field in the form', () => {
    const wrapper = mountPanel([])
    expect(wrapper.text()).not.toContain('ISBN')
    expect(wrapper.findAll('.scan__fields input')).toHaveLength(3)
  })

  it('shows the metadata source badge on each search result', () => {
    const wrapper = mountPanel([
      { title: 'Идиот', author: 'Достоевский', pages: 620, source: 'google' },
      { title: 'Солярис', source: 'openlibrary' },
      { title: 'Мастер и Маргарита', source: 'archive' },
      { title: 'Без источника' },
    ])
    expect(wrapper.findAll('.scan__result-source').map((badge) => badge.text())).toEqual([
      'Google Books',
      'Open Library',
      'Internet Archive',
    ])
  })

  it('puts find and add actions on one row with an add icon and no find-another link', async () => {
    const wrapper = mountPanel([])
    const actions = wrapper.find('.scan__actions')
    expect(actions.exists()).toBe(true)
    const buttons = actions.findAll('button')
    expect(buttons).toHaveLength(2)
    expect(buttons[0].text()).toContain(i18n.global.t('scan.findBook'))
    expect(buttons[1].text()).toContain(i18n.global.t('scan.addToShelf'))
    expect(buttons[1].find('svg.icon').exists()).toBe(true)
    expect(wrapper.find('.scan__link').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Найти другую книгу')

    await buttons[0].trigger('click')
    expect(wrapper.emitted('find-book')).toEqual([[]])
  })

  it('uses the shared status switcher with icons', async () => {
    const wrapper = mountPanel([])
    const buttons = wrapper.findAll('.scan__sheet .segmented button')
    expect(buttons.map((button) => button.text())).toEqual(['Хочу прочитать', 'Читаю', 'Прочитано'])
    expect(buttons.every((button) => button.find('svg.icon').exists())).toBe(true)
    expect(buttons[0].classes()).toContain('active')

    await buttons[1].trigger('click')
    expect(wrapper.emitted('update:status')).toEqual([['reading']])
  })

  it('shows a tap hint above the form instead of photo buttons', () => {
    const wrapper = mountPanel([])
    const hint = wrapper.find('.scan__sheet > .book-photo-hint')
    expect(hint.exists()).toBe(true)
    expect(hint.text()).toBe(i18n.global.t('scan.photoHint'))
    expect(hint.element.nextElementSibling?.classList.contains('scan__fields')).toBe(true)
    expect(wrapper.findAll('.book-photo-btn')).toHaveLength(0)
  })
})
