// Pure text matching helpers for OCR output and catalog results: homoglyph
// repair, search normalization, relevance scoring and ranking. Covered by
// src/bookMatch.test.ts.

/**
 * Latin letters that are visually identical or near-identical to Cyrillic
 * ones. Only applied to words that already contain Cyrillic, so English
 * titles stay intact.
 */
const HOMOGLYPHS: Record<string, string> = {
  A: 'А',
  B: 'В',
  C: 'С',
  E: 'Е',
  H: 'Н',
  K: 'К',
  M: 'М',
  O: 'О',
  P: 'Р',
  T: 'Т',
  X: 'Х',
  a: 'а',
  c: 'с',
  e: 'е',
  h: 'н',
  k: 'к',
  m: 'м',
  o: 'о',
  p: 'р',
  t: 'т',
  x: 'х',
  y: 'у',
}

const CYRILLIC = /[А-Яа-яЁё]/

/** Replaces Latin lookalikes with Cyrillic inside Cyrillic words. */
export function fixHomoglyphs(text: string): string {
  return text.replace(/[\p{L}]+/gu, (word) => {
    if (!CYRILLIC.test(word)) return word
    let changed = false
    let out = ''
    for (const char of word) {
      const mapped = HOMOGLYPHS[char]
      if (mapped) changed = true
      out += mapped ?? char
    }
    return changed ? out : word
  })
}

/** Lowercase, homoglyph-safe, punctuation-free form used for matching. */
export function normalizeForSearch(text: string): string {
  return fixHomoglyphs(text)
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function tokens(normalized: string): string[] {
  return normalized ? normalized.split(' ') : []
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost)
    }
    prev = row
  }
  return prev[b.length]
}

/** Similarity of two normalized words, tolerant to OCR typos and inflections. */
export function tokenSimilarity(a: string, b: string): number {
  if (a === b) return 1
  const shortest = Math.min(a.length, b.length)
  const longest = Math.max(a.length, b.length)
  if (shortest < 3) return 0
  if (a.startsWith(b) || b.startsWith(a)) return 0.7 + 0.3 * (shortest / longest)
  const sim = 1 - levenshtein(a, b) / longest
  return sim >= 0.65 ? sim : 0
}

function coverage(target: string[], pool: string[]): number {
  if (!target.length) return 0
  if (!pool.length) return 0
  let total = 0
  for (const word of target) {
    let best = 0
    for (const candidate of pool) {
      const sim = tokenSimilarity(word, candidate)
      if (sim > best) best = sim
      if (best === 1) break
    }
    total += best
  }
  return total / target.length
}

export interface Matchable {
  title?: string
  author?: string
  cover?: string
  pages?: number
}

/**
 * Relevance of a catalog result to what OCR read (or the user typed), 0..1.
 * Title coverage dominates; author and full-string similarity break ties, so
 * an exact match without a cover still beats a pretty wrong book.
 */
export function matchScore(meta: Matchable, query: string): number {
  const title = normalizeForSearch(meta.title ?? '')
  const queryNorm = normalizeForSearch(query)
  if (!title || !queryNorm) return 0
  const queryTokens = tokens(queryNorm)
  const titleCoverage = coverage(tokens(title), queryTokens)
  const author = normalizeForSearch(meta.author ?? '')
  const authorCoverage = author ? coverage(tokens(author), queryTokens) : 0
  const rawCharSim = 1 - levenshtein(title, queryNorm) / Math.max(title.length, queryNorm.length)
  // Small accidental character overlap between unrelated strings is noise.
  const charSim = rawCharSim >= 0.55 ? rawCharSim : 0
  let bonus = 0
  if (title === queryNorm) bonus = 0.1
  else if (title.length >= 4 && queryNorm.includes(title)) bonus = 0.05
  const score = 0.65 * titleCoverage + 0.2 * authorCoverage + 0.15 * charSim + bonus
  return Math.min(1, score)
}

function quality(meta: Matchable): number {
  return (meta.cover ? 0.02 : 0) + (meta.pages ? 0.005 : 0) + (meta.author ? 0.005 : 0)
}

/** Sorts results by relevance to the query, keeping provider order on ties. */
export function rankMetadata<T extends Matchable>(list: T[], query: string): T[] {
  return list
    .map((meta, index) => ({
      meta,
      index,
      score: matchScore(meta, query),
      quality: quality(meta),
    }))
    .sort((a, b) => b.score - a.score || b.quality - a.quality || a.index - b.index)
    .map((entry) => entry.meta)
}
