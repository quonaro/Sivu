import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import PromptDialog from './PromptDialog.vue'

const mounted: VueWrapper[] = []

function render(props: {
  open: boolean
  title: string
  value?: string
  placeholder?: string
  confirmLabel?: string
}): VueWrapper {
  const wrapper = mount(PromptDialog, { props, attachTo: document.body })
  mounted.push(wrapper)
  return wrapper
}

function input(): HTMLInputElement {
  const element = document.body.querySelector<HTMLInputElement>('.prompt__input')
  if (!element) throw new Error('prompt input is not rendered')
  return element
}

function type(value: string): void {
  const element = input()
  element.value = value
  element.dispatchEvent(new Event('input', { bubbles: true }))
}

afterEach(() => {
  while (mounted.length) mounted.pop()?.unmount()
  document.body.innerHTML = ''
  document.documentElement.style.overflow = ''
  document.body.style.overflow = ''
})

describe('PromptDialog', () => {
  it('shows the title, placeholder and initial value, and focuses the input', async () => {
    const wrapper = render({
      open: false,
      title: 'Новая полка',
      value: 'Старое имя',
      placeholder: 'Название полки',
    })
    await wrapper.setProps({ open: true })
    await nextTick()
    await nextTick()

    expect(document.body.querySelector('.modal__title')?.textContent).toBe('Новая полка')
    expect(input().placeholder).toBe('Название полки')
    expect(input().value).toBe('Старое имя')
    expect(document.activeElement).toBe(input())
  })

  it('confirms the typed value and closes on form submit', async () => {
    const wrapper = render({ open: true, title: 'Новая полка', confirmLabel: 'Создать' })
    await nextTick()

    type('Фантастика')
    await nextTick()
    const form = document.body.querySelector<HTMLFormElement>('form.modal')
    form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await nextTick()

    expect(wrapper.emitted('confirm')).toEqual([['Фантастика']])
    expect(wrapper.emitted('close')).toHaveLength(1)
    const submit = document.body.querySelector<HTMLButtonElement>('button[type="submit"]')
    expect(submit?.textContent?.trim()).toBe('Создать')
  })

  it('closes without confirming on cancel', async () => {
    const wrapper = render({ open: true, title: 'Новая полка' })
    await nextTick()

    document.body.querySelector<HTMLButtonElement>('.btn--ghost')?.click()
    await nextTick()

    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(wrapper.emitted('confirm')).toBeUndefined()
  })

  it('closes on Escape and resets the value the next time it opens', async () => {
    const wrapper = render({ open: true, title: 'Новая полка', value: 'Первое' })
    await nextTick()
    expect(input().value).toBe('Первое')

    type('Черновик')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))
    await nextTick()
    expect(wrapper.emitted('close')).toHaveLength(1)

    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true, value: 'Второе' })
    await nextTick()
    expect(input().value).toBe('Второе')
  })
})
