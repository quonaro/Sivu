import { describe, expect, it } from 'vitest'
import { fixHomoglyphs, matchScore, normalizeForSearch, rankMetadata } from './bookMatch'

describe('fixHomoglyphs', () => {
  it('repairs Latin lookalikes inside Cyrillic words only', () => {
    expect(fixHomoglyphs('Идиoт')).toBe('Идиот')
    expect(fixHomoglyphs('Bойна и mир')).toBe('Война и мир')
    expect(fixHomoglyphs('Crime and Punishment')).toBe('Crime and Punishment')
    expect(fixHomoglyphs('iPhone')).toBe('iPhone')
  })
})

describe('normalizeForSearch', () => {
  it('lowercases, folds ё and strips punctuation', () => {
    expect(normalizeForSearch('  «Фёдор Достоевский»! ')).toBe('федор достоевский')
    expect(normalizeForSearch('Идиoт')).toBe('идиот')
  })
})

describe('matchScore', () => {
  it('scores an exact title above a partial or unrelated one', () => {
    const exact = matchScore({ title: 'Идиот', author: 'Фёдор Достоевский' }, 'Идиот')
    const partial = matchScore({ title: 'Идиот. Том 7' }, 'Идиот')
    const unrelated = matchScore({ title: 'Солярис' }, 'Идиот')
    expect(exact).toBeGreaterThan(0.8)
    expect(partial).toBeGreaterThan(unrelated)
    expect(unrelated).toBe(0)
  })

  it('tolerates an OCR typo and a title+author query', () => {
    const query = 'Идиог Фёдор Достоевский'
    expect(matchScore({ title: 'Идиот', author: 'Фёдор Достоевский' }, query)).toBeGreaterThan(0.6)
    expect(matchScore({ title: 'Идиот', author: 'Фёдор Достоевский' }, 'Идиoт')).toBeGreaterThan(
      0.8,
    )
  })

  it('does not let a matching author stand in for a wrong title', () => {
    const wrongTitle = matchScore({ title: 'Солярис', author: 'Фёдор Достоевский' }, 'Идиот')
    expect(wrongTitle).toBeLessThan(0.3)
  })
})

describe('rankMetadata', () => {
  it('puts the exact match first even when another result has a cover', () => {
    const ranked = rankMetadata(
      [
        { title: 'Солярис', cover: 'cover.jpg' },
        { title: 'Идиот' },
        { title: 'Идиот. Том 7', cover: 'cover2.jpg' },
      ],
      'Идиот',
    )
    expect(ranked.map((meta) => meta.title)).toEqual(['Идиот', 'Идиот. Том 7', 'Солярис'])
  })

  it('keeps provider order for equally relevant results without covers', () => {
    const ranked = rankMetadata([{ title: 'Солярис' }, { title: 'Белая гвардия' }], 'Идиот')
    expect(ranked.map((meta) => meta.title)).toEqual(['Солярис', 'Белая гвардия'])
  })
})
