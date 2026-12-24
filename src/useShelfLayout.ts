import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { shelfColumns, shelfScale, WIDE_LAYOUT_MIN_WIDTH } from './shelf'

/** Current layout viewport width (documentElement first, like store capacity). */
export function readShelfViewportWidth(): number {
  if (typeof document !== 'undefined') {
    const width = document.documentElement?.clientWidth ?? 0
    if (width > 0) return width
  }
  if (typeof window !== 'undefined') return window.innerWidth || 0
  return 0
}

/**
 * Reactive library layout: on wide screens every cabinet is shown in a grid
 * and books use a larger scale tier (see shelf.ts for the shared constants).
 */
export function useShelfLayout() {
  const width = ref(readShelfViewportWidth())

  function sync(): void {
    width.value = readShelfViewportWidth()
  }

  onMounted(() => {
    sync()
    window.addEventListener('resize', sync)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('resize', sync)
  })

  return {
    width,
    scale: computed(() => shelfScale(width.value)),
    columns: computed(() => shelfColumns(width.value)),
    wide: computed(() => width.value >= WIDE_LAYOUT_MIN_WIDTH),
  }
}
