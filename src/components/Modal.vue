<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { isTopModal, popModal, pushModal } from '../modalStack'

const props = withDefaults(
  defineProps<{
    open: boolean
    title?: string
    label?: string
    tag?: string
    closable?: boolean
  }>(),
  {
    tag: 'div',
    closable: true,
  },
)

const emit = defineEmits<{
  close: []
  'update:open': [value: boolean]
  submit: [event: Event]
}>()

defineOptions({ inheritAttrs: false, name: 'AppModal' })

const token = Symbol('modal')
const titleId = `modal-title-${useId()}`
const panel = ref<HTMLElement | null>(null)

let active = false
let previousFocus: HTMLElement | null = null

// Registration is synchronous so a dialog mounted already open still locks
// scroll; DOM focus waits for the panel to render.
function activate(): void {
  if (active) return
  active = true
  previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  pushModal(token)
  void nextTick().then(() => {
    if (!active) return
    const target =
      panel.value?.querySelector<HTMLElement>('[autofocus], [data-autofocus]') ?? panel.value
    target?.focus({ preventScroll: true })
  })
}

function deactivate(): void {
  if (!active) return
  active = false
  popModal(token)
  if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true })
  previousFocus = null
}

watch(
  () => props.open,
  (open) => {
    if (open) activate()
    else deactivate()
  },
  { immediate: true, flush: 'post' },
)

function requestClose(): void {
  if (!props.closable) return
  emit('update:open', false)
  emit('close')
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !props.open || !isTopModal(token)) return
  if (!props.closable) return
  event.preventDefault()
  requestClose()
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  deactivate()
})
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div v-if="open" class="modal-backdrop" @click.self="requestClose">
        <component
          :is="tag"
          ref="panel"
          v-bind="$attrs"
          class="modal"
          role="dialog"
          aria-modal="true"
          tabindex="-1"
          :aria-labelledby="title ? titleId : undefined"
          :aria-label="title ? undefined : label"
          @submit.prevent="emit('submit', $event)"
        >
          <header v-if="title || $slots.header" class="modal__head">
            <h2 v-if="title" :id="titleId" class="modal__title">{{ title }}</h2>
            <slot name="header" />
          </header>
          <slot />
          <div v-if="$slots.footer" class="modal__actions">
            <slot name="footer" />
          </div>
        </component>
      </div>
    </Transition>
  </Teleport>
</template>
