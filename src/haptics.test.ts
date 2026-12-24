import { afterEach, describe, expect, it, vi } from 'vitest'
import { tapFeedback } from './haptics'

describe('tapFeedback', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('vibrates for a short tap when the API is available', () => {
    const vibrate = vi.fn()
    vi.stubGlobal('navigator', { vibrate })
    tapFeedback()
    expect(vibrate).toHaveBeenCalledWith(10)
  })

  it('accepts a custom duration', () => {
    const vibrate = vi.fn()
    vi.stubGlobal('navigator', { vibrate })
    tapFeedback(25)
    expect(vibrate).toHaveBeenCalledWith(25)
  })

  it('does nothing when the Vibration API is unavailable', () => {
    vi.stubGlobal('navigator', {})
    expect(() => tapFeedback()).not.toThrow()
  })
})
