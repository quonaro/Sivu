<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AppIcon from './AppIcon.vue'

const emit = defineEmits<{
  'new-book': []
  'new-shelf': []
  'new-cabinet': []
}>()

const { t } = useI18n()
const open = ref(false)
const root = ref<HTMLElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)

function close(): void {
  open.value = false
}

function onPointerDown(event: PointerEvent): void {
  if (event.target instanceof Node && root.value?.contains(event.target)) return
  close()
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !open.value) return
  event.preventDefault()
  close()
  trigger.value?.focus({ preventScroll: true })
}

function bind(active: boolean): void {
  if (active) {
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeydown)
  } else {
    document.removeEventListener('pointerdown', onPointerDown, true)
    window.removeEventListener('keydown', onKeydown)
  }
}

watch(open, bind)
onBeforeUnmount(() => bind(false))

function pick(action: 'book' | 'shelf' | 'cabinet'): void {
  close()
  if (action === 'book') emit('new-book')
  else if (action === 'shelf') emit('new-shelf')
  else emit('new-cabinet')
}
</script>

<template>
  <div ref="root" class="add-fab" :class="{ 'add-fab--open': open }">
    <Transition name="add-fab-menu">
      <div v-if="open" class="add-fab__menu" role="menu" :aria-label="t('library.addMenu')">
        <button type="button" class="add-fab__item" role="menuitem" @click="pick('book')">
          <AppIcon name="book" />
          <span>{{ t('library.newBook') }}</span>
        </button>
        <button type="button" class="add-fab__item" role="menuitem" @click="pick('shelf')">
          <AppIcon name="shelf" />
          <span>{{ t('library.newShelfRow') }}</span>
        </button>
        <button type="button" class="add-fab__item" role="menuitem" @click="pick('cabinet')">
          <AppIcon name="cabinet" />
          <span>{{ t('library.newCabinet') }}</span>
        </button>
      </div>
    </Transition>
    <button
      ref="trigger"
      type="button"
      class="add-fab__button"
      :aria-label="t('library.addMenu')"
      aria-haspopup="menu"
      :aria-expanded="open"
      @click="open = !open"
    >
      <AppIcon name="plus" class="add-fab__icon" />
    </button>
  </div>
</template>
