import { afterEach, describe, expect, it } from 'vitest'
import { isTopModal, popModal, pushModal } from './modalStack'

afterEach(() => {
  document.documentElement.style.overflow = ''
  document.body.style.overflow = ''
})

describe('modalStack', () => {
  it('locks page scroll while open and restores previous overflow', () => {
    document.documentElement.style.overflow = 'scroll'
    document.body.style.overflow = 'auto'

    const token = Symbol('modal')
    pushModal(token)
    expect(document.documentElement.style.overflow).toBe('hidden')
    expect(document.body.style.overflow).toBe('hidden')

    popModal(token)
    expect(document.documentElement.style.overflow).toBe('scroll')
    expect(document.body.style.overflow).toBe('auto')
  })

  it('keeps only the topmost token on top', () => {
    const first = Symbol('first')
    const second = Symbol('second')
    pushModal(first)
    pushModal(second)

    expect(isTopModal(first)).toBe(false)
    expect(isTopModal(second)).toBe(true)

    popModal(second)
    expect(isTopModal(first)).toBe(true)
    popModal(first)
    expect(isTopModal(first)).toBe(false)
  })

  it('stays locked until the last nested modal closes', () => {
    const first = Symbol('first')
    const second = Symbol('second')
    pushModal(first)
    pushModal(second)

    popModal(first)
    expect(document.documentElement.style.overflow).toBe('hidden')

    popModal(second)
    expect(document.documentElement.style.overflow).toBe('')
    expect(document.body.style.overflow).toBe('')
  })

  it('ignores duplicate and unknown tokens', () => {
    const token = Symbol('modal')
    pushModal(token)
    pushModal(token)
    popModal(token)
    expect(document.documentElement.style.overflow).toBe('')

    expect(() => popModal(Symbol('unknown'))).not.toThrow()
  })
})
