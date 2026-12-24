import { afterEach, describe, expect, it } from 'vitest'
import { disableContextMenu } from './contextMenu'

describe('disableContextMenu', () => {
  let cleanup: (() => void) | undefined

  afterEach(() => {
    cleanup?.()
    cleanup = undefined
  })

  it('prevents the native context menu on any element', () => {
    cleanup = disableContextMenu(document)
    const event = new Event('contextmenu', { bubbles: true, cancelable: true })
    document.body.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
  })

  it('intercepts before a descendant can stop propagation', () => {
    cleanup = disableContextMenu(document)
    const child = document.createElement('div')
    child.addEventListener('contextmenu', (event) => event.stopPropagation())
    document.body.append(child)
    try {
      const event = new Event('contextmenu', { bubbles: true, cancelable: true })
      child.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(true)
    } finally {
      child.remove()
    }
  })

  it('stops preventing events after cleanup', () => {
    const stop = disableContextMenu(document)
    stop()
    const event = new Event('contextmenu', { bubbles: true, cancelable: true })
    document.body.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
  })
})
