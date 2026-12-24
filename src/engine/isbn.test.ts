import { describe, expect, it } from 'vitest'
import { isbn10to13, isbn13to10, normalizeISBN, validISBN10, validISBN13 } from './isbn'

// Parity vectors shared with engine/isbn_test.go - change both sides together.
describe('ISBN', () => {
  it('normalizes separators away', () => {
    expect(normalizeISBN('978-5-389-01666-8')).toBe('9785389016668')
    expect(normalizeISBN(' 0 306 40615 x ')).toBe('030640615X')
    expect(normalizeISBN('ISBN 9785389016668')).toBe('9785389016668')
  })

  it('validates ISBN-10 and ISBN-13', () => {
    expect(validISBN10('0306406152')).toBe(true)
    expect(validISBN10('043942089X')).toBe(true)
    expect(validISBN13('9780306406157')).toBe(true)
    expect(validISBN10('0306406153')).toBe(false)
    expect(validISBN13('9785389016669')).toBe(false)
  })

  it('converts between ISBN-10 and ISBN-13', () => {
    expect(isbn10to13('0306406152')).toBe('9780306406157')
    expect(isbn13to10('9780306406157')).toBe('0306406152')
    expect(isbn13to10('9791234567896')).toBeNull()
    expect(isbn10to13('0306406153')).toBeNull()
  })
})
