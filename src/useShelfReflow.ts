import { onBeforeUnmount, onMounted } from 'vue'
import { reflowOverflowingShelves } from './store'

/**
 * Re-split shelves into continuation cabinets when the viewport narrows
 * (rotation or window resize) so spines are never clipped by the old width.
 */
export function useShelfReflow(isBusy: () => boolean = () => false): void {
  let width = 0
  let timer = 0

  function onResize(): void {
    const next = document.documentElement.clientWidth || window.innerWidth
    if (!next || next === width) return
    width = next
    window.clearTimeout(timer)
    timer = window.setTimeout(() => {
      timer = 0
      if (!isBusy()) void reflowOverflowingShelves()
    }, 150)
  }

  onMounted(() => {
    width = document.documentElement.clientWidth || window.innerWidth
    window.addEventListener('resize', onResize)
  })
  onBeforeUnmount(() => {
    window.clearTimeout(timer)
    window.removeEventListener('resize', onResize)
  })
}
