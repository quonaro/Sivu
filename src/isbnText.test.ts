import { describe, expect, it } from 'vitest'
import { findISBN13 } from './isbnText'

describe('findISBN13', () => {
  it('finds a hyphenated or spaced ISBN-13 with a valid checksum', () => {
    expect(findISBN13('ISBN 978-5-17-118903-7 Идиот')).toBe('9785171189037')
    expect(findISBN13('Издательство АСТ 978 5 17 118903 7')).toBe('9785171189037')
  })

  it('converts a valid ISBN-10 to ISBN-13', () => {
    expect(findISBN13('ISBN 5-17-118903-X')).toBe('9785171189037')
  })

  it('rejects a broken checksum and text without an ISBN', () => {
    expect(findISBN13('ISBN 978-5-17-118903-5')).toBeNull()
    expect(findISBN13('Идиот Фёдор Достоевский 1869')).toBeNull()
  })
})
