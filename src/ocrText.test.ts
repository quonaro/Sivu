import { describe, expect, it } from 'vitest'
import { cleanLine, ctcDecode, parseSpineRead } from './ocrText'

describe('ctcDecode', () => {
  const dict = ['A', 'B', ' ']

  it('collapses repeats and drops blanks', () => {
    // classes = dict + blank at 0 and an explicit space class at the end
    const classes = dict.length + 2
    const frames = 6
    const probs = new Float32Array(frames * classes)
    const set = (t: number, c: number, v = 0.9) => {
      probs[t * classes + c] = v
    }
    // A, A (repeat), blank, B, space, A
    set(0, 1)
    set(1, 1)
    set(2, 0, 0.99)
    set(3, 2)
    set(4, 4) // space class = dict.length + 1
    set(5, 1)
    const out = ctcDecode(probs, frames, classes, dict)
    expect(out.text).toBe('AB A')
    expect(out.confidence).toBeCloseTo(0.9)
  })

  it('handles empty and short inputs', () => {
    expect(ctcDecode([], 0, 0, dict)).toEqual({ text: '', confidence: 0 })
    expect(ctcDecode(new Float32Array(4), 2, 3, dict)).toEqual({ text: '', confidence: 0 })
  })
})

describe('parseSpineRead', () => {
  it('picks the largest, most confident line as title and keeps the rest as author', () => {
    const read = parseSpineRead([
      { text: 'Маршалл Голдсмит', confidence: 0.92, fontSize: 34 },
      { text: 'лучшая версия себя', confidence: 0.95, fontSize: 42 },
    ])
    expect(read).not.toBeNull()
    expect(read?.title).toBe('лучшая версия себя')
    expect(read?.author).toBe('Маршалл Голдсмит')
    expect(read?.text).toBe('Маршалл Голдсмит лучшая версия себя')
    expect(read?.confidence).toBeGreaterThan(0.9)
  })

  it('drops noise, punctuation-only and low-confidence lines', () => {
    const read = parseSpineRead([
      { text: '...', confidence: 0.99, fontSize: 40 },
      { text: 'А', confidence: 0.99, fontSize: 40 },
      { text: 'ио', confidence: 0.2, fontSize: 40 },
      { text: 'Идиот', confidence: 0.9, fontSize: 36 },
    ])
    expect(read?.title).toBe('Идиот')
    expect(read?.author).toBe('')
    expect(parseSpineRead([])).toBeNull()
    expect(parseSpineRead([{ text: '  ', confidence: 1, fontSize: 10 }])).toBeNull()
  })

  it('cleans punctuation at the line edges', () => {
    expect(cleanLine('  «Идиот»  ')).toBe('Идиот')
    expect(cleanLine('лучшая   версия')).toBe('лучшая версия')
  })
})
