import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { SegmentedOption } from '../segmented'
import SegmentedControl from './SegmentedControl.vue'

const statusOptions: SegmentedOption<'want' | 'reading' | 'finished'>[] = [
  { value: 'want', label: 'Хочу прочитать', icon: 'bookmark' },
  { value: 'reading', label: 'Читаю', icon: 'book-open' },
  { value: 'finished', label: 'Прочитано', icon: 'check-circle' },
]

describe('SegmentedControl', () => {
  it('renders options with icons and emits the selected value with the click event', async () => {
    const wrapper = mount(SegmentedControl, {
      props: { modelValue: 'want' as const, options: statusOptions },
    })
    const buttons = wrapper.findAll('button')

    expect(buttons.map((button) => button.text())).toEqual(['Хочу прочитать', 'Читаю', 'Прочитано'])
    expect(wrapper.classes()).toContain('segmented--icons')
    expect(buttons.every((button) => button.classes().includes('segmented__with-icon'))).toBe(true)
    expect(buttons.every((button) => button.find('svg.icon').exists())).toBe(true)
    expect(buttons[0].classes()).toContain('active')
    expect(buttons[0].attributes('aria-pressed')).toBe('true')

    await buttons[1].trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([['reading']])
    const change = wrapper.emitted('change')?.[0]
    if (!change) throw new Error('Expected change event')
    expect(change[0]).toBe('reading')
    expect((change[1] as Event).type).toBe('click')
  })

  it('works without icons and highlights the current model value', () => {
    const wrapper = mount(SegmentedControl, {
      props: {
        modelValue: 'en',
        options: [
          { value: 'ru', label: 'Русский' },
          { value: 'en', label: 'English' },
        ],
      },
    })

    expect(wrapper.findAll('button')[1].classes()).toContain('active')
    expect(wrapper.find('svg.icon').exists()).toBe(false)
    expect(wrapper.find('.segmented__with-icon').exists()).toBe(false)
  })

  it('maps the role to matching ARIA state attributes', () => {
    const group = mount(SegmentedControl, {
      props: { modelValue: 'want' as const, options: statusOptions, ariaLabel: 'Статус' },
    })
    expect(group.attributes('role')).toBe('group')
    expect(group.attributes('aria-label')).toBe('Статус')
    expect(group.findAll('button')[0].attributes('aria-pressed')).toBe('true')

    const radios = mount(SegmentedControl, {
      props: { modelValue: 'want' as const, options: statusOptions, role: 'radiogroup' },
    })
    expect(radios.attributes('role')).toBe('radiogroup')
    expect(radios.findAll('button')[0].attributes('role')).toBe('radio')
    expect(radios.findAll('button')[0].attributes('aria-checked')).toBe('true')

    const tabs = mount(SegmentedControl, {
      props: { modelValue: 'want' as const, options: statusOptions, role: 'tablist' },
    })
    expect(tabs.attributes('role')).toBe('tablist')
    expect(tabs.findAll('button')[0].attributes('role')).toBe('tab')
    expect(tabs.findAll('button')[0].attributes('aria-selected')).toBe('true')
  })

  it('uses per-option aria labels when provided', () => {
    const wrapper = mount(SegmentedControl, {
      props: {
        modelValue: 0,
        options: [
          { value: 0, label: '4', ariaLabel: '4 книги' },
          { value: 1, label: '5', ariaLabel: '5 книг' },
        ],
      },
    })
    expect(wrapper.findAll('button')[0].attributes('aria-label')).toBe('4 книги')
  })
})
