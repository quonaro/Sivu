// Extracts an ISBN-13 from recognized OCR text when the checksum is valid.
// Pure and covered by src/isbnText.test.ts.

import { isbn10to13, normalizeISBN, validISBN10, validISBN13 } from './engine/isbn'

const CANDIDATE = /[0-9][0-9\s-]{8,20}[0-9Xx]/g

function canonical(raw: string): string | null {
  const isbn = normalizeISBN(raw)
  if (
    isbn.length === 13 &&
    validISBN13(isbn) &&
    (isbn.startsWith('978') || isbn.startsWith('979'))
  ) {
    return isbn
  }
  if (isbn.length === 10 && validISBN10(isbn)) return isbn10to13(isbn)
  return null
}

/** Returns the first valid ISBN-13 found in OCR text, else null. */
export function findISBN13(text: string): string | null {
  for (const match of text.matchAll(CANDIDATE)) {
    const isbn = canonical(match[0])
    if (isbn) return isbn
  }
  return null
}
