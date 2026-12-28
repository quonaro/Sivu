import { normalizeForSearch, rankMetadata, tokenSimilarity } from './bookMatch'
import { cachedCatalog } from './catalogCache'
import { openLibraryCoverUrl } from './cover'
import { isbn10to13, normalizeISBN, validISBN10, validISBN13 } from './engine/isbn'

/** Per-provider network timeout, so one slow catalog does not stall search. */
const PROVIDER_TIMEOUT_MS = 6000

async function fetchCatalog(url: string): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS)
  try {
    return await fetch(url, { signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

export type MetadataSource = 'google' | 'openlibrary' | 'archive'

export interface Metadata {
  title?: string
  author?: string
  publisher?: string
  year?: number
  pages?: number
  cover?: string
  /** Which catalog the result came from (shown as a badge in the scan form). */
  source?: MetadataSource
}

/** Canonical ISBN-13 for any valid ISBN-10/13 input, else null. */
export function toISBN13(raw: string): string | null {
  const s = normalizeISBN(raw)
  if (validISBN13(s)) return s
  if (validISBN10(s)) return isbn10to13(s)
  return null
}

function yearFrom(value?: string | number): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const match = String(value ?? '').match(/\d{4}/)
  return match ? Number(match[0]) : undefined
}

function escapeArchiveQuery(value: string): string {
  return value
    .replace(/[\\"():[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// --- Open Library ----------------------------------------------------------

interface OpenLibraryBook {
  title?: string
  authors?: Array<{ name?: string }>
  publishers?: Array<{ name?: string }>
  publish_date?: string
  number_of_pages?: number
  cover?: { small?: string; medium?: string; large?: string }
}

function toOpenLibraryMetadata(entry: OpenLibraryBook): Metadata {
  return {
    title: entry.title,
    author:
      entry.authors
        ?.map((a) => a.name)
        .filter(Boolean)
        .join(', ') || undefined,
    publisher:
      entry.publishers
        ?.map((p) => p.name)
        .filter(Boolean)
        .join(', ') || undefined,
    year: yearFrom(entry.publish_date),
    pages: entry.number_of_pages,
    cover: entry.cover?.large ?? entry.cover?.medium ?? entry.cover?.small,
    source: 'openlibrary',
  }
}

async function lookupOpenLibraryByISBN(isbn: string): Promise<Metadata | null> {
  try {
    const url = `https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`
    const res = await fetchCatalog(url)
    if (!res.ok) return null
    const json = (await res.json()) as Record<string, OpenLibraryBook>
    const entry = json[`ISBN:${isbn}`]
    return entry ? toOpenLibraryMetadata(entry) : null
  } catch {
    return null
  }
}

interface OpenLibrarySearchDoc {
  title?: string
  author_name?: string[]
  publisher?: string[]
  first_publish_year?: number
  number_of_pages_median?: number
  cover_i?: number
  language?: string[]
}

/** Prefer Russian editions (when the data says so) and results that have a cover. */
function openLibraryDocScore(doc: OpenLibrarySearchDoc): number {
  let score = 0
  if (doc.language?.includes('rus')) score += 4
  if (doc.cover_i) score += 2
  if (doc.number_of_pages_median) score += 1
  return score
}

function toOpenLibrarySearchMetadata(d: OpenLibrarySearchDoc): Metadata {
  return {
    title: d.title,
    author: d.author_name?.join(', '),
    publisher: d.publisher?.[0],
    year: d.first_publish_year,
    pages: d.number_of_pages_median,
    cover: d.cover_i ? openLibraryCoverUrl(d.cover_i, 'L') : undefined,
    source: 'openlibrary' as const,
  }
}

async function searchOpenLibrary(query: string): Promise<Metadata[]> {
  try {
    const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=8&fields=title,author_name,publisher,first_publish_year,number_of_pages_median,cover_i,language`
    const res = await fetchCatalog(url)
    if (!res.ok) return []
    const json = (await res.json()) as { docs?: OpenLibrarySearchDoc[] }
    return [...(json.docs ?? [])]
      .sort((a, b) => openLibraryDocScore(b) - openLibraryDocScore(a))
      .slice(0, 5)
      .map(toOpenLibrarySearchMetadata)
  } catch {
    return []
  }
}

export const BROWSE_LIMIT = 50

async function loadBrowseBooks(limit: number): Promise<Metadata[]> {
  try {
    const res = await fetchCatalog(`https://openlibrary.org/trending/weekly.json?limit=${limit}`)
    if (res.ok) {
      const json = (await res.json()) as { works?: OpenLibrarySearchDoc[] }
      const works = (json.works ?? [])
        .map((doc) => (doc.title ? toOpenLibrarySearchMetadata(doc) : null))
        .filter((meta): meta is Metadata => meta !== null)
      if (works.length) return mergeMetadata(works).slice(0, limit)
    }
  } catch {
    // Fall through to the subject search below.
  }
  const fallback = await searchOpenLibrary('subject:fiction')
  return fallback.slice(0, limit)
}

/** Starter list for the search screen: Open Library's trending books, with a subject fallback. */
export function browseBooks(limit = BROWSE_LIMIT): Promise<Metadata[]> {
  return cachedCatalog(
    `browse:${limit}`,
    () => loadBrowseBooks(limit),
    (books) => books.length === 0,
  )
}

// --- Google Books (optional API key; skipped when missing) -----------------

function googleBooksKey(): string | null {
  const key = import.meta.env.VITE_GOOGLE_BOOKS_KEY
  return typeof key === 'string' && key.trim() ? key.trim() : null
}

interface GoogleVolume {
  volumeInfo?: {
    title?: string
    authors?: string[]
    publisher?: string
    publishedDate?: string
    pageCount?: number
    language?: string
    imageLinks?: {
      smallThumbnail?: string
      thumbnail?: string
      medium?: string
      large?: string
    }
  }
}

function toGoogleMetadata(item: GoogleVolume): Metadata | null {
  const info = item.volumeInfo
  if (!info?.title) return null
  const rawCover =
    info.imageLinks?.large ??
    info.imageLinks?.medium ??
    info.imageLinks?.thumbnail ??
    info.imageLinks?.smallThumbnail
  return {
    title: info.title,
    author: info.authors?.join(', ') || undefined,
    publisher: info.publisher || undefined,
    year: yearFrom(info.publishedDate),
    pages: info.pageCount,
    cover: rawCover?.replace(/^http:\/\//, 'https://'),
    source: 'google',
  }
}

async function googleVolumes(url: string): Promise<GoogleVolume[]> {
  try {
    const res = await fetchCatalog(url)
    if (!res.ok) return []
    const json = (await res.json()) as { items?: GoogleVolume[] }
    return json.items ?? []
  } catch {
    return []
  }
}

async function lookupGoogleByISBN(isbn: string): Promise<Metadata | null> {
  const key = googleBooksKey()
  const keyParam = key ? `&key=${encodeURIComponent(key)}` : ''
  const url = `https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}&maxResults=3${keyParam}`
  for (const item of await googleVolumes(url)) {
    const meta = toGoogleMetadata(item)
    if (meta) return meta
  }
  return null
}

async function searchGoogle(query: string): Promise<Metadata[]> {
  const key = googleBooksKey()
  const keyParam = key ? `&key=${encodeURIComponent(key)}` : ''
  const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=5&printType=books${keyParam}`
  const items = await googleVolumes(url)
  return items
    .map(toGoogleMetadata)
    .filter((meta): meta is Metadata => meta !== null)
    .sort((a, b) => Number(!!b.cover) - Number(!!a.cover))
}

// --- Internet Archive (free, no API key) -----------------------------------

interface ArchiveDoc {
  identifier?: string
  title?: string
  creator?: string | string[]
  year?: number | string
  language?: string | string[]
}

function toArchiveMetadata(doc: ArchiveDoc): Metadata | null {
  if (!doc.identifier || !doc.title) return null
  const creators = Array.isArray(doc.creator) ? doc.creator : doc.creator ? [doc.creator] : []
  return {
    title: doc.title,
    author: creators.join(', ') || undefined,
    year: yearFrom(doc.year),
    cover: `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
    source: 'archive',
  }
}

async function searchArchiveRaw(query: string): Promise<ArchiveDoc[]> {
  try {
    const params = new URLSearchParams()
    params.set('q', query)
    for (const field of ['identifier', 'title', 'creator', 'year', 'language']) {
      params.append('fl[]', field)
    }
    params.set('rows', '10')
    params.set('page', '1')
    params.set('output', 'json')
    const res = await fetchCatalog(`https://archive.org/advancedsearch.php?${params.toString()}`)
    if (!res.ok) return []
    const json = (await res.json()) as { response?: { docs?: ArchiveDoc[] } }
    return json.response?.docs ?? []
  } catch {
    return []
  }
}

async function lookupArchiveByISBN(isbn: string): Promise<Metadata | null> {
  const docs = await searchArchiveRaw(`isbn:${isbn} AND mediatype:texts`)
  for (const doc of docs) {
    const meta = toArchiveMetadata(doc)
    if (meta) return meta
  }
  return null
}

const ARCHIVE_STOP_WORDS = new Set([
  'и',
  'в',
  'во',
  'на',
  'не',
  'что',
  'как',
  'the',
  'a',
  'an',
  'and',
  'of',
  'in',
  'on',
])

async function searchArchive(query: string): Promise<Metadata[]> {
  const cleaned = escapeArchiveQuery(query)
  const terms = cleaned
    .split(' ')
    .map((word) => normalizeForSearch(word))
    .filter((word) => word.length > 1 && !ARCHIVE_STOP_WORDS.has(word))
  if (!terms.length) return []
  const titleOr = terms.map((word) => `(title:(${word}) OR creator:(${word}))`).join(' OR ')
  const docs = await searchArchiveRaw(`(${titleOr}) AND mediatype:texts`)
  const needed = Math.max(1, Math.ceil(terms.length * 0.5))
  return docs
    .filter((doc) => {
      const creator = Array.isArray(doc.creator) ? doc.creator.join(' ') : (doc.creator ?? '')
      const text = normalizeForSearch(`${doc.title ?? ''} ${creator}`)
      const words = text.split(' ')
      let matched = 0
      for (const term of terms) {
        if (text.includes(term) || words.some((word) => tokenSimilarity(term, word) >= 0.75)) {
          matched++
        }
      }
      return matched >= needed
    })
    .map(toArchiveMetadata)
    .filter((meta): meta is Metadata => meta !== null)
    .slice(0, 5)
}

// --- aggregation -----------------------------------------------------------

type Lookup = (isbn: string) => Promise<Metadata | null>

const LOOKUPS: Lookup[] = [lookupGoogleByISBN, lookupOpenLibraryByISBN, lookupArchiveByISBN]

async function lookupIsbnProviders(isbn: string): Promise<Metadata | null> {
  for (const lookup of LOOKUPS) {
    const meta = await lookup(isbn)
    if (meta?.title) return meta
  }
  return null
}

/**
 * Look a book up by ISBN across all providers in priority order. Online-only
 * and best-effort: callers must keep the manual entry path working offline.
 */
export function lookupByISBN(raw: string): Promise<Metadata | null> {
  const isbn = toISBN13(raw)
  if (!isbn) return Promise.resolve(null)
  return cachedCatalog(
    `isbn:${isbn}`,
    () => lookupIsbnProviders(isbn),
    (meta) => !meta?.title,
  )
}

/** Merge duplicates across providers, keeping provider priority and filling gaps. */
export function mergeMetadata(list: Metadata[]): Metadata[] {
  const merged: Metadata[] = []
  const byTitle = new Map<string, number>()
  for (const meta of list) {
    if (!meta.title) continue
    const key = normalizeForSearch(meta.title)
    const index = byTitle.get(key)
    if (index === undefined) {
      byTitle.set(key, merged.length)
      merged.push(meta)
      continue
    }
    const prev = merged[index]
    merged[index] = {
      ...prev,
      author: prev.author ?? meta.author,
      publisher: prev.publisher ?? meta.publisher,
      year: prev.year ?? meta.year,
      pages: prev.pages ?? meta.pages,
      cover: prev.cover ?? meta.cover,
    }
  }
  return merged
}

export const SEARCH_LIMIT = 8

/** Free-text search across Google Books (if configured), Open Library and Internet Archive. */
export function searchBooks(query: string): Promise<Metadata[]> {
  const q = query.trim()
  if (!q) return Promise.resolve([])
  return cachedCatalog(
    `search:${normalizeForSearch(q)}`,
    async () => {
      const [google, openlibrary, archive] = await Promise.all([
        searchGoogle(q),
        searchOpenLibrary(q),
        searchArchive(q),
      ])
      const merged = mergeMetadata([...google, ...openlibrary, ...archive])
      return rankMetadata(merged, q).slice(0, SEARCH_LIMIT)
    },
    (books) => books.length === 0,
  )
}
