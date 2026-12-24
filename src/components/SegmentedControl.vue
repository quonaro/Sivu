<script setup lang="ts" generic="T extends string | number">
import { computed } from 'vue'
import type { SegmentedOption } from '../segmented'
import AppIcon from './AppIcon.vue'

type SegmentedRole = 'group' | 'radiogroup' | 'tablist'

const props = withDefaults(
  defineProps<{
    modelValue: T
    options: SegmentedOption<T>[]
    role?: SegmentedRole
    ariaLabel?: string
  }>(),
  { role: 'group', ariaLabel: undefined },
)

const emit = defineEmits<{
  'update:modelValue': [value: T]
  change: [value: T, event: MouseEvent]
}>()

const hasIcons = computed(() => props.options.some((option) => option.icon))

function select(value: T, event: MouseEvent): void {
  emit('update:modelValue', value)
  emit('change', value, event)
}
</script>

<template>
  <div
    class="segmented"
    :class="{ 'segmented--icons': hasIcons }"
    :role="role"
    :aria-label="ariaLabel"
  >
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      :role="role === 'tablist' ? 'tab' : role === 'radiogroup' ? 'radio' : undefined"
      :aria-selected="role === 'tablist' ? modelValue === option.value : undefined"
      :aria-checked="role === 'radiogroup' ? modelValue === option.value : undefined"
      :aria-pressed="role === 'group' ? modelValue === option.value : undefined"
      :aria-label="option.ariaLabel"
      :class="{
        active: modelValue === option.value,
        'segmented__with-icon': option.icon,
      }"
      @click="select(option.value, $event)"
    >
      <AppIcon v-if="option.icon" :name="option.icon" />
      <span>{{ option.label }}</span>
    </button>
  </div>
</template>
