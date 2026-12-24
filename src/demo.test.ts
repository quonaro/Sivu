import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bookDims } from './bookSize'
import { DEMO_BOOKS, DEMO_CABINETS } from './demo'

describe('demo library', () => {
  it('has 40 books spread over four cabinets', () => {
    expect(DEMO_BOOKS).toHaveLength(40)
    expect(DEMO_CABINETS).toHaveLength(4)
    const cabinetKeys = new Set(DEMO_CABINETS.map((cabinet) => cabinet.key))
    for (const book of DEMO_BOOKS) expect(cabinetKeys.has(book.cabinet)).toBe(true)
    expect(new Set(DEMO_BOOKS.map((book) => book.title)).size).toBe(40)
  })

  it('uses 40 distinct physical formats with varied proportions', () => {
    const formats = new Set(
      DEMO_BOOKS.map((book) => `${book.size.width}x${book.size.height}x${book.size.thickness}`),
    )
    expect(formats.size).toBe(40)

    const ratios = new Set(
      DEMO_BOOKS.map((book) => (book.size.width / book.size.height).toFixed(3)),
    )
    expect(ratios.size).toBe(40)
    const scaled = new Set(DEMO_BOOKS.map((book) => bookDims(book.size).width.toFixed(3)))
    expect(scaled.size).toBeGreaterThan(30)

    const thicknesses = new Set(DEMO_BOOKS.map((book) => book.size.thickness))
    expect(thicknesses.size).toBeGreaterThan(20)
  })

  it('mixes statuses, ratings, quotes and reading minutes', () => {
    const statuses = new Set(DEMO_BOOKS.map((book) => book.status))
    expect(statuses).toEqual(new Set(['want', 'reading', 'finished']))
    expect(DEMO_BOOKS.some((book) => book.rating)).toBe(true)
    expect(DEMO_BOOKS.some((book) => book.quote)).toBe(true)
    expect(DEMO_BOOKS.some((book) => book.minutes)).toBe(true)
  })

  it('points every book at a downloaded cover asset', () => {
    const covers = new Set(DEMO_BOOKS.map((book) => book.cover))
    expect(covers.size).toBe(40)
    for (const book of DEMO_BOOKS) {
      expect(book.cover).toMatch(/^\/demo\/covers\/\d{2}\.webp$/)
      const file = resolve(process.cwd(), 'public', book.cover.slice(1))
      expect(existsSync(file), file).toBe(true)
    }
  })
})
