import { describe, expect, it } from 'vitest'
import {
  cleanLine,
  ctcDecode,
  isImprintLine,
  parseSpineRead,
  pickBetterRead,
  searchQueries,
  selectTextBoxes,
} from './ocrText'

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
  it('prefers a short large title over a long smaller author line', () => {
    const read = parseSpineRead([
      { text: 'Фёдор Михайлович Достоевский', confidence: 0.92, fontSize: 30 },
      { text: 'Идиот', confidence: 0.95, fontSize: 42 },
    ])
    expect(read?.title).toBe('Идиот')
    expect(read?.author).toBe('Фёдор Михайлович Достоевский')
  })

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

describe('spine search preparation', () => {
  it('drops publisher imprints from author and query but keeps the title', () => {
    const read = parseSpineRead([
      { text: 'Фёдор Достоевский', confidence: 0.9, fontSize: 12 },
      { text: 'Идиот', confidence: 0.95, fontSize: 42 },
      { text: 'Эксмо', confidence: 0.99, fontSize: 20 },
    ])
    expect(read?.title).toBe('Идиот')
    expect(read?.author).toBe('Фёдор Достоевский')
    expect(read?.text).toBe('Фёдор Достоевский Идиот')
    expect(isImprintLine('Издательство АСТ')).toBe(true)
    expect(isImprintLine('Эксмо')).toBe(true)
    expect(isImprintLine('Идиот')).toBe(false)
  })

  it('repairs Latin/cyrillic homoglyphs in recognized lines', () => {
    expect(cleanLine('Идиoт')).toBe('Идиот')
    expect(cleanLine('Bойна и мир')).toBe('Война и мир')
  })

  it('offers title+author, title-only and full-text queries without duplicates', () => {
    expect(
      searchQueries({
        title: 'Идиот',
        author: 'Фёдор Достоевский',
        text: 'Фёдор Достоевский Идиот',
        confidence: 0.9,
      }),
    ).toEqual(['Идиот Фёдор Достоевский', 'Идиот', 'Фёдор Достоевский Идиот'])
    expect(searchQueries({ title: 'Идиот', author: '', text: 'Идиот', confidence: 0.9 })).toEqual([
      'Идиот',
    ])
  })
})

describe('pickBetterRead', () => {
  const a = { title: 'Идиот', author: '', text: 'Идиот', confidence: 0.9 }
  const b = { title: 'Идиот', author: 'Достоевский', text: 'Идиот Достоевский', confidence: 0.92 }
  const worse = { title: 'Идиот', author: '', text: 'Идиот', confidence: 0.7 }

  it('prefers the higher-confidence read and survives a missing one', () => {
    expect(pickBetterRead(a, b)).toBe(b)
    expect(pickBetterRead(b, a)).toBe(b)
    expect(pickBetterRead(null, a)).toBe(a)
    expect(pickBetterRead(a, null)).toBe(a)
    expect(pickBetterRead(a, worse)).toBe(a)
    expect(pickBetterRead(null, null)).toBeNull()
  })
})

describe('selectTextBoxes', () => {
  it('drops duplicate overlapping boxes and returns reading order', () => {
    const boxes = [
      { x: 10, y: 80, w: 60, h: 20, score: 200 },
      { x: 10, y: 10, w: 60, h: 20, score: 100 },
      { x: 12, y: 12, w: 58, h: 18, score: 180 },
      { x: 2, y: 2, w: 3, h: 3, score: 255 },
    ]
    expect(selectTextBoxes(boxes).map((b) => b.y)).toEqual([12, 80])
    expect(selectTextBoxes(boxes)[0].score).toBe(180)
  })

  it('caps the number of boxes', () => {
    const boxes = Array.from({ length: 12 }, (_, i) => ({
      x: 0,
      y: i * 30,
      w: 40,
      h: 20,
      score: 100 - i,
    }))
    expect(selectTextBoxes(boxes, 8)).toHaveLength(8)
  })
})
