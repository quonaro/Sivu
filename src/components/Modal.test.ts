import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import Modal from './Modal.vue'

const mounted: VueWrapper[] = []

function render(
  props: {
    open: boolean
    title?: string
    label?: string
    tag?: string
    closable?: boolean
    class?: string
    'data-test'?: string
  },
  slots?: Record<string, () => ReturnType<typeof h>>,
): VueWrapper {
  const wrapper = mount(Modal, { props, slots, attachTo: document.body })
  mounted.push(wrapper)
  return wrapper
}

function dialog(): HTMLElement {
  const element = document.body.querySelector<HTMLElement>('[role="dialog"]')
  if (!element) throw new Error('dialog is not rendered')
  return element
}

afterEach(() => {
  while (mounted.length) mounted.pop()?.unmount()
  document.body.innerHTML = ''
  document.documentElement.style.overflow = ''
  document.body.style.overflow = ''
})

describe('Modal', () => {
  it('renders nothing while closed', () => {
    render({ open: false, title: 'Новая полка' })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  })

  it('renders an accessible dialog with the title', async () => {
    render({ open: true, title: 'Новая полка' }, { default: () => h('p', 'Тело') })
    await nextTick()

    const panel = dialog()
    expect(panel.classList.contains('modal')).toBe(true)
    expect(panel.getAttribute('aria-modal')).toBe('true')
    expect(panel.textContent).toContain('Новая полка')
    expect(panel.textContent).toContain('Тело')

    const title = panel.querySelector('h2')
    expect(title?.textContent).toBe('Новая полка')
    expect(panel.getAttribute('aria-labelledby')).toBe(title?.id)
    expect(panel.getAttribute('aria-label')).toBeNull()
  })

  it('uses the label prop as aria-label when there is no title', async () => {
    render({ open: true, label: 'Выбор полки' })
    await nextTick()

    const panel = dialog()
    expect(panel.getAttribute('aria-label')).toBe('Выбор полки')
    expect(panel.getAttribute('aria-labelledby')).toBeNull()
    expect(panel.querySelector('h2')).toBeNull()
  })

  it('forwards attrs and merges classes on the panel', async () => {
    render({ open: true, class: 'extra', 'data-test': 'panel' })
    await nextTick()

    const panel = dialog()
    expect(panel.classList.contains('modal')).toBe(true)
    expect(panel.classList.contains('extra')).toBe(true)
    expect(panel.dataset.test).toBe('panel')
  })

  it('renders custom header and footer slots', async () => {
    render(
      { open: true },
      {
        header: () => h('p', { class: 'custom-head' }, 'Заголовок'),
        default: () => h('p', 'Тело'),
        footer: () => h('button', { type: 'button', class: 'custom-foot' }, 'Готово'),
      },
    )
    await nextTick()

    const panel = dialog()
    expect(panel.querySelector('.modal__head .custom-head')?.textContent).toBe('Заголовок')
    expect(panel.querySelector('.modal__actions .custom-foot')?.textContent).toBe('Готово')
  })

  it('omits the actions wrapper without a footer slot', async () => {
    render({ open: true })
    await nextTick()
    expect(dialog().querySelector('.modal__actions')).toBeNull()
  })

  it('closes on backdrop click but not on panel clicks', async () => {
    const wrapper = render({ open: true })
    await nextTick()

    dialog().click()
    expect(wrapper.emitted('close')).toBeUndefined()

    document.body.querySelector<HTMLElement>('.modal-backdrop')?.click()
    expect(wrapper.emitted('update:open')).toEqual([[false]])
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('does not close on backdrop click or Escape when not closable', async () => {
    const wrapper = render({ open: true, closable: false })
    await nextTick()

    document.body.querySelector<HTMLElement>('.modal-backdrop')?.click()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))
    await nextTick()

    expect(wrapper.emitted('close')).toBeUndefined()
    expect(wrapper.emitted('update:open')).toBeUndefined()
  })

  it('closes on Escape and ignores other keys', async () => {
    const wrapper = render({ open: true })
    await nextTick()

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    expect(wrapper.emitted('close')).toBeUndefined()

    const escapeEvent = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })
    window.dispatchEvent(escapeEvent)
    expect(escapeEvent.defaultPrevented).toBe(true)
    expect(wrapper.emitted('update:open')).toEqual([[false]])
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('routes Escape only to the topmost modal in a stack', async () => {
    const first = render({ open: true, title: 'Первый' })
    const second = render({ open: true, title: 'Второй' })
    await nextTick()

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))
    await nextTick()

    expect(first.emitted('close')).toBeUndefined()
    expect(second.emitted('close')).toHaveLength(1)
  })

  it('locks page scroll until the last nested modal closes', async () => {
    const first = render({ open: true })
    const second = render({ open: true })
    await nextTick()
    expect(document.documentElement.style.overflow).toBe('hidden')
    expect(document.body.style.overflow).toBe('hidden')

    await first.setProps({ open: false })
    expect(document.documentElement.style.overflow).toBe('hidden')

    await second.setProps({ open: false })
    expect(document.documentElement.style.overflow).toBe('')
    expect(document.body.style.overflow).toBe('')
  })

  it('focuses the panel on open and restores focus on close', async () => {
    const trigger = document.createElement('button')
    document.body.append(trigger)
    trigger.focus()

    const wrapper = render({ open: false })
    await wrapper.setProps({ open: true })
    await nextTick()
    expect(document.activeElement).toBe(dialog())

    await wrapper.setProps({ open: false })
    expect(document.activeElement).toBe(trigger)
  })

  it('focuses an autofocus field inside the panel', async () => {
    render(
      { open: true },
      {
        default: () => h('input', { autofocus: true, 'data-test': 'field' }),
      },
    )
    await nextTick()
    await nextTick()

    const input = document.body.querySelector<HTMLInputElement>('[data-test="field"]')
    expect(document.activeElement).toBe(input)
  })

  it('unlocks scroll and restores focus when unmounted while open', async () => {
    const trigger = document.createElement('button')
    document.body.append(trigger)
    trigger.focus()

    const wrapper = render({ open: true })
    await nextTick()
    expect(document.documentElement.style.overflow).toBe('hidden')
    wrapper.unmount()
    mounted.splice(mounted.indexOf(wrapper), 1)

    expect(document.documentElement.style.overflow).toBe('')
    expect(document.activeElement).toBe(trigger)
  })

  it('renders the panel as the tag prop and emits submit', async () => {
    const wrapper = render(
      { open: true, tag: 'form' },
      { default: () => h('button', { type: 'submit' }, 'Ок') },
    )
    await nextTick()

    const form = document.body.querySelector<HTMLFormElement>('form.modal')
    expect(form).not.toBeNull()
    const event = new Event('submit', { bubbles: true, cancelable: true })
    form?.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
    expect(wrapper.emitted('submit')).toHaveLength(1)
    expect(wrapper.emitted('submit')?.[0]?.[0]).toBe(event)
  })

  it('keeps the slot content reactive with component props', async () => {
    const Host = defineComponent({
      setup() {
        return () =>
          h(Modal, { open: true }, { default: () => h('p', { class: 'slot-text' }, 'Привет') })
      },
    })
    const wrapper = mount(Host, { attachTo: document.body })
    mounted.push(wrapper)
    await nextTick()
    expect(dialog().querySelector('.slot-text')?.textContent).toBe('Привет')
  })
})
