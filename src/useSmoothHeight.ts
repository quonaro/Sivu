import { onBeforeUnmount, onMounted, type Ref } from 'vue'

const MOTION_EASING = 'cubic-bezier(0.4, 0, 0.2, 1)'
const MIN_DURATION_MS = 180
const MAX_DURATION_MS = 360
const MS_PER_PX = 2.5
/** Class toggled on the wrapper while its height is animating. */
export const HEIGHT_ANIMATING_CLASS = 'height-animating'

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/**
 * Animates height changes of `wrapper` when the intrinsic height of `content`
 * changes (e.g. a shelf grows when its first book arrives, pushing the shelves
 * below). Uses the Web Animations API on `height` from the previous measured
 * height to the new intrinsic height, so the wrapper never has to be pinned
 * with inline styles and there is no jump when the animation ends.
 */
export function useSmoothHeight(
  wrapper: Ref<HTMLElement | null>,
  content: Ref<HTMLElement | null>,
): void {
  let observer: ResizeObserver | null = null
  let contentHeight = 0
  let animation: Animation | null = null

  function stopAnimation(): void {
    const el = wrapper.value
    el?.classList.remove(HEIGHT_ANIMATING_CLASS)
    if (!animation) return
    animation.onfinish = null
    animation.cancel()
    animation = null
  }

  function measure(): void {
    const wrap = wrapper.value
    const contentEl = content.value
    if (!wrap || !contentEl) return
    const next = contentEl.getBoundingClientRect().height
    if (!next) return
    if (!contentHeight) {
      contentHeight = next
      return
    }
    if (Math.abs(next - contentHeight) < 0.5) return
    const previous = contentHeight
    contentHeight = next
    if (prefersReducedMotion() || typeof wrap.animate !== 'function') {
      stopAnimation()
      return
    }
    const live = animation ? wrap.getBoundingClientRect().height : 0
    stopAnimation()
    const from = live > 0 ? live : previous
    if (Math.abs(next - from) < 0.5) return
    const distance = Math.abs(next - from)
    const duration = Math.min(
      MAX_DURATION_MS,
      Math.max(MIN_DURATION_MS, Math.round(distance * MS_PER_PX)),
    )
    wrap.classList.add(HEIGHT_ANIMATING_CLASS)
    const running = wrap.animate([{ height: `${from}px` }, { height: `${next}px` }], {
      duration,
      easing: MOTION_EASING,
      fill: 'none',
    })
    animation = running
    running.onfinish = () => {
      if (animation !== running) return
      animation = null
      wrap.classList.remove(HEIGHT_ANIMATING_CLASS)
    }
  }

  onMounted(() => {
    const contentEl = content.value
    if (!contentEl) return
    measure()
    if (typeof ResizeObserver === 'undefined') return
    observer = new ResizeObserver(measure)
    observer.observe(contentEl)
  })

  onBeforeUnmount(() => {
    stopAnimation()
    observer?.disconnect()
    observer = null
  })
}
