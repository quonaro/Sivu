<script setup lang="ts">
import { ref, watch } from 'vue'
import Modal from './Modal.vue'

const props = defineProps<{
  open: boolean
  title: string
  value?: string
  placeholder?: string
  confirmLabel?: string
}>()

const emit = defineEmits<{ close: []; confirm: [value: string] }>()

const text = ref('')

watch(
  () => props.open,
  (open) => {
    if (open) text.value = props.value ?? ''
  },
  { immediate: true },
)

function submit() {
  emit('confirm', text.value)
  emit('close')
}
</script>

<template>
  <Modal :open="open" :title="title" tag="form" @close="emit('close')" @submit="submit">
    <input v-model="text" class="prompt__input" :placeholder="placeholder" autofocus />
    <template #footer>
      <button type="button" class="btn btn--ghost" @click="emit('close')">Отмена</button>
      <button type="submit" class="btn">{{ confirmLabel ?? 'Готово' }}</button>
    </template>
  </Modal>
</template>
