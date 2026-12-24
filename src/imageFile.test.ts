import { describe, expect, it } from 'vitest'
import { fitWithin, readFileAsDataURL } from './imageFile'

describe('fitWithin', () => {
  it('keeps small images untouched', () => {
    expect(fitWithin(640, 480, 1280)).toEqual({ width: 640, height: 480 })
    expect(fitWithin(1280, 1280, 1280)).toEqual({ width: 1280, height: 1280 })
  })

  it('scales down the longest side and preserves aspect ratio', () => {
    expect(fitWithin(4000, 3000, 1280)).toEqual({ width: 1280, height: 960 })
    expect(fitWithin(3000, 4000, 1000)).toEqual({ width: 750, height: 1000 })
  })

  it('never collapses a dimension to zero', () => {
    expect(fitWithin(10000, 1, 1000)).toEqual({ width: 1000, height: 1 })
    expect(fitWithin(0, 0, 1280)).toEqual({ width: 0, height: 0 })
  })
})

describe('readFileAsDataURL', () => {
  it('reads a picked file as a data URL', async () => {
    const blob = new Blob(['hi'], { type: 'text/plain' })
    await expect(readFileAsDataURL(blob)).resolves.toBe('data:text/plain;base64,aGk=')
  })
})
