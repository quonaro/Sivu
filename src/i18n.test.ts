import { describe, expect, it } from 'vitest'
import { i18n, messages } from './i18n'

function flatten(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix]
  return Object.entries(value).flatMap(([key, child]) =>
    flatten(child, prefix ? `${prefix}.${key}` : key),
  )
}

describe('i18n', () => {
  it('ru and en define the same keys', () => {
    expect(flatten(messages.en).sort()).toEqual(flatten(messages.ru).sort())
  })

  it('pluralizes Russian book counts', () => {
    i18n.global.locale.value = 'ru'
    const t = i18n.global.t
    expect(t('shelf.books', 1)).toBe('книга в шкафу')
    expect(t('shelf.books', 3)).toBe('книги в шкафу')
    expect(t('shelf.books', 5)).toBe('книг в шкафу')
    expect(t('shelf.books', 0)).toBe('книг в шкафу')
  })

  it('pluralizes English book counts', () => {
    i18n.global.locale.value = 'en'
    const t = i18n.global.t
    expect(t('shelf.books', 1)).toBe('book in the cabinet')
    expect(t('shelf.books', 2)).toBe('books in the cabinet')
    expect(t('shelf.books', 0)).toBe('books in the cabinet')
    i18n.global.locale.value = 'ru'
  })
})
