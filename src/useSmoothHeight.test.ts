import { mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HEIGHT_ANIMATING_CLASS, useSmoothHeight } from './useSmoothHeight'

const Harness = defineComponent({
  setup() {
    const wrap = ref<HTMLElement | null>(null)
    const content = ref<HTMLElement | null>(null)
    useSmoothHeight(wrap, content)
    return { wrap, content }
  },
  template: '<div ref="wrap" class="wrap"><div ref="content" class="content" /></div>',
})

interface FakeAnimation {
  keyframes: Array<{ height?: string }>
  options: KeyframeAnimationOptions
  onfinish: (() => void) | null
  cancel: ReturnType<typeof vi.fn>
}

describe('useSmoothHeight', () => {
  let contentHeight = 86
  let wrapHeight = 86
  let resizeCallbacks: Array<() => void> = []
  let animations: FakeAnimation[] = []
  const original = globalThis.ResizeObserver
  const originalAnimate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate')

  beforeEach(() => {
    contentHeight = 86
    wrapHeight = 86
    resizeCallbacks = []
    animations = []
    class StubResizeObserver {
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe(): void {
        resizeCallbacks.push(() => this.callback([], this as unknown as ResizeObserver))
      }
      unobserve(): void {}
      disconnect(): void {}
    }
    globalThis.ResizeObserver = StubResizeObserver as unknown as typeof ResizeObserver
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const height = this.classList.contains('content')
        ? contentHeight
        : this.classList.contains('wrap')
          ? wrapHeight
          : 0
      return { height } as DOMRect
    })
    Object.defineProperty(Element.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: (frames: Keyframe[], options?: KeyframeAnimationOptions) => {
        const fake: FakeAnimation = {
          keyframes: frames as Array<{ height?: string }>,
          options: (options ?? {}) as KeyframeAnimationOptions,
          onfinish: null,
          cancel: vi.fn(),
        }
        animations.push(fake)
        return fake as unknown as Animation
      },
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    globalThis.ResizeObserver = original
    if (originalAnimate) Object.defineProperty(Element.prototype, 'animate', originalAnimate)
    else Reflect.deleteProperty(Element.prototype, 'animate')
  })

  it('tweens the wrapper height from the old to the new content height', () => {
    const wrapper = mount(Harness)
    const wrap = wrapper.find('.wrap').element as HTMLElement
    expect(animations).toHaveLength(0)

    contentHeight = 170
    for (const callback of resizeCallbacks) callback()

    expect(animations).toHaveLength(1)
    expect(animations[0].keyframes).toEqual([{ height: '86px' }, { height: '170px' }])
    expect(animations[0].options.duration).toBe(210)
    expect(animations[0].options.easing).toBe('cubic-bezier(0.4, 0, 0.2, 1)')
    expect(wrap.classList.contains(HEIGHT_ANIMATING_CLASS)).toBe(true)
    expect(wrap.style.height).toBe('')

    animations[0].onfinish?.()
    expect(wrap.classList.contains(HEIGHT_ANIMATING_CLASS)).toBe(false)
  })

  it('continues from the live height when the content changes mid-animation', () => {
    mount(Harness)

    contentHeight = 170
    for (const callback of resizeCallbacks) callback()
    // While the transition is in flight the visible height is between 86 and 170.
    wrapHeight = 130
    contentHeight = 220
    for (const callback of resizeCallbacks) callback()

    expect(animations).toHaveLength(2)
    expect(animations[0].cancel).toHaveBeenCalled()
    expect(animations[1].keyframes).toEqual([{ height: '130px' }, { height: '220px' }])
    expect(animations[1].options.duration).toBe(225)
  })

  it('skips the animation when the user prefers reduced motion', () => {
    const originalMatchMedia = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia
    try {
      const wrapper = mount(Harness)
      const wrap = wrapper.find('.wrap').element as HTMLElement
      contentHeight = 170
      for (const callback of resizeCallbacks) callback()
      expect(animations).toHaveLength(0)
      expect(wrap.classList.contains(HEIGHT_ANIMATING_CLASS)).toBe(false)
    } finally {
      window.matchMedia = originalMatchMedia
    }
  })
})
