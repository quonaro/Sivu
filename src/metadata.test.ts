import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BROWSE_LIMIT, browseBooks, lookupByISBN, searchBooks } from './metadata'

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

interface MockResponse {
  ok: boolean
  json: () => Promise<unknown>
}

function jsonResponse(body: unknown, ok = true): MockResponse {
  return { ok, json: async () => body }
}

describe('searchBooks', () => {
  it('prefers Russian editions with covers and uses larger cover URLs', async () => {
    const docs = [
      { title: 'Crime and Punishment', author_name: ['Dostoevsky'], cover_i: 10 },
      {
        title: 'Преступление и наказание',
        author_name: ['Фёдор Достоевский'],
        cover_i: 20,
        language: ['rus'],
        number_of_pages_median: 520,
      },
      { title: 'Без обложки', author_name: ['Автор'], language: ['rus'] },
      { title: 'Another edition', author_name: ['Dostoevsky'] },
    ]
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ docs }),
    }))
    vi.stubGlobal('fetch', fetchMock)

    const results = await searchBooks('Преступление и наказание')
    expect(results.map((r) => r.title)).toEqual([
      'Преступление и наказание',
      'Crime and Punishment',
      'Без обложки',
      'Another edition',
    ])
    expect(results[0].cover).toBe('https://covers.openlibrary.org/b/id/20-L.jpg')
    expect(results[1].cover).toBe('https://covers.openlibrary.org/b/id/10-L.jpg')
    const urls = fetchMock.mock.calls.map((call) => String((call as unknown[])[0]))
    expect(urls.find((url) => url.includes('openlibrary.org/search.json'))).toContain('language')
  })

  it('returns no results for an empty query without calling the API', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    expect(await searchBooks('   ')).toEqual([])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('merges Google Books, Open Library and Internet Archive results and dedupes by title', async () => {
    vi.stubEnv('VITE_GOOGLE_BOOKS_KEY', 'test-key')
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input)
      if (url.includes('googleapis.com/books/v1/volumes')) {
        return jsonResponse({
          items: [
            {
              volumeInfo: {
                title: 'Идиот',
                authors: ['Фёдор Достоевский'],
                publisher: 'Эксмо',
                publishedDate: '2005',
                pageCount: 620,
                language: 'ru',
                imageLinks: { thumbnail: 'http://books.google.com/idiot.jpg' },
              },
            },
            {
              volumeInfo: { title: 'Белая гвардия', authors: ['Михаил Булгаков'] },
            },
          ],
        })
      }
      if (url.includes('openlibrary.org/search.json')) {
        return jsonResponse({
          docs: [
            {
              title: 'Идиот',
              author_name: ['Фёдор Достоевский'],
              cover_i: 20,
              publisher: ['Азбука'],
              language: ['rus'],
            },
            { title: 'Солярис', author_name: ['Станислав Лем'], cover_i: 30 },
          ],
        })
      }
      if (url.includes('archive.org/advancedsearch.php')) {
        return jsonResponse({
          response: {
            docs: [
              { identifier: 'idiot-dup', title: 'Идиот', creator: 'F. Dostoevsky', year: 1999 },
              {
                identifier: 'idiot-7',
                title: 'Идиот. Том 7',
                creator: ['Фёдор Достоевский'],
                year: 1904,
              },
            ],
          },
        })
      }
      return jsonResponse({}, false)
    })
    vi.stubGlobal('fetch', fetchMock)

    const results = await searchBooks('Идиот')
    expect(results.map((r) => r.title)).toEqual([
      'Идиот',
      'Идиот. Том 7',
      'Солярис',
      'Белая гвардия',
    ])
    expect(results[0]).toMatchObject({
      title: 'Идиот',
      publisher: 'Эксмо',
      cover: 'https://books.google.com/idiot.jpg',
      source: 'google',
    })
    // Missing fields are filled by the Open Library duplicate, without replacing the cover.
    expect(results[0].author).toBe('Фёдор Достоевский')
    expect(results[1]).toMatchObject({
      title: 'Идиот. Том 7',
      author: 'Фёдор Достоевский',
      source: 'archive',
      cover: 'https://archive.org/services/img/idiot-7',
    })
    expect(results[2]).toMatchObject({
      title: 'Солярис',
      source: 'openlibrary',
      cover: 'https://covers.openlibrary.org/b/id/30-L.jpg',
    })
  })

  it('queries Google Books without a key and passes the key when configured', async () => {
    const urls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        urls.push(String(input))
        return jsonResponse({ docs: [], response: { docs: [] } })
      }),
    )
    await searchBooks('Идиот')
    const google = urls.find((url) => url.includes('googleapis.com'))
    expect(google).toBeDefined()
    expect(google).not.toContain('key=')
    expect(urls.some((url) => url.includes('openlibrary.org'))).toBe(true)
    expect(urls.some((url) => url.includes('archive.org'))).toBe(true)

    localStorage.clear()
    urls.length = 0
    vi.stubEnv('VITE_GOOGLE_BOOKS_KEY', 'test-key')
    await searchBooks('Идиот')
    expect(urls.find((url) => url.includes('googleapis.com'))).toContain('key=test-key')
  })

  it('ranks an exact title above a wrong title with a cover from a higher-priority provider', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input)
        if (url.includes('googleapis.com')) {
          return jsonResponse({
            items: [
              {
                volumeInfo: {
                  title: 'Солярис',
                  authors: ['Станислав Лем'],
                  imageLinks: { thumbnail: 'https://books.google.com/solaris.jpg' },
                },
              },
            ],
          })
        }
        if (url.includes('openlibrary.org/search.json')) {
          return jsonResponse({
            docs: [{ title: 'Идиот', author_name: ['Фёдор Достоевский'] }],
          })
        }
        return jsonResponse({ response: { docs: [] } })
      }),
    )
    const results = await searchBooks('Идиот')
    expect(results.map((r) => r.title)).toEqual(['Идиот', 'Солярис'])
  })

  it('keeps archive results that differ by one OCR typo in a word', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        if (String(input).includes('archive.org')) {
          return jsonResponse({
            response: {
              docs: [
                { identifier: 'idiot', title: 'Идиот', creator: 'Фёдор Достоевский' },
                { identifier: 'other', title: 'Солярис', creator: 'Станислав Лем' },
              ],
            },
          })
        }
        return jsonResponse({ docs: [] })
      }),
    )
    const results = await searchBooks('Идиот Достоевкский')
    expect(results.map((r) => r.title)).toContain('Идиот')
  })

  it('caches search results locally and reuses them for repeat queries', async () => {
    const fetchMock = vi.fn(async (input: string | URL) =>
      String(input).includes('openlibrary.org/search.json')
        ? jsonResponse({
            docs: [{ title: 'Идиот', author_name: ['Фёдор Достоевский'], cover_i: 20 }],
          })
        : jsonResponse({ docs: [], response: { docs: [] } }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const first = await searchBooks('  Идиот ')
    const calls = fetchMock.mock.calls.length
    const second = await searchBooks('идиот')
    expect(second).toEqual(first)
    expect(fetchMock).toHaveBeenCalledTimes(calls)
  })

  it('keeps stale cached results when the network returns nothing', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000)
    const fetchMock = vi.fn(async (input: string | URL) =>
      String(input).includes('openlibrary.org/search.json')
        ? jsonResponse({ docs: [{ title: 'Идиот', author_name: ['Фёдор Достоевский'] }] })
        : jsonResponse({ docs: [], response: { docs: [] } }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const cached = await searchBooks('Идиот')
    expect(cached.map((r) => r.title)).toEqual(['Идиот'])

    now.mockReturnValue(1_000 + 48 * 60 * 60 * 1000)
    const emptyFetch = vi.fn(async () => jsonResponse({ docs: [], response: { docs: [] } }))
    vi.stubGlobal('fetch', emptyFetch)
    expect((await searchBooks('Идиот')).map((r) => r.title)).toEqual(['Идиот'])
    expect(emptyFetch).toHaveBeenCalled()
  })
})

describe('browseBooks', () => {
  it('maps Open Library trending works into a starter list', async () => {
    const fetchMock = vi.fn(async (_input: string | URL) =>
      jsonResponse({
        works: [
          {
            title: 'Atomic Habits',
            author_name: ['James Clear'],
            cover_i: 12539702,
            first_publish_year: 2016,
          },
          { title: 'Atomic Habits', author_name: ['James Clear'] },
          { author_name: ['No Title'] },
        ],
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const results = await browseBooks(5)
    expect(String(fetchMock.mock.calls[0][0])).toContain('/trending/weekly.json')
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({
      title: 'Atomic Habits',
      author: 'James Clear',
      year: 2016,
      source: 'openlibrary',
      cover: 'https://covers.openlibrary.org/b/id/12539702-L.jpg',
    })
  })

  it('falls back to a subject search when trending is unavailable', async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      if (String(input).includes('/trending/')) return jsonResponse({}, false)
      return jsonResponse({
        docs: [{ title: 'Солярис', author_name: ['Станислав Лем'], cover_i: 30 }],
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const results = await browseBooks(3)
    expect(String(fetchMock.mock.calls[1][0])).toContain('subject%3Afiction')
    expect(results.map((r) => r.title)).toEqual(['Солярис'])
  })

  it('requests a larger starter list by default and caches it', async () => {
    const works = Array.from({ length: BROWSE_LIMIT }, (_, index) => ({
      title: `Book ${index + 1}`,
      author_name: ['Author'],
      cover_i: index + 1,
    }))
    const fetchMock = vi.fn(async (_input: string | URL) => jsonResponse({ works }))
    vi.stubGlobal('fetch', fetchMock)

    const first = await browseBooks()
    expect(String(fetchMock.mock.calls[0][0])).toContain(`limit=${BROWSE_LIMIT}`)
    expect(first).toHaveLength(BROWSE_LIMIT)
    const calls = fetchMock.mock.calls.length
    const second = await browseBooks()
    expect(second).toEqual(first)
    expect(fetchMock).toHaveBeenCalledTimes(calls)
  })
})

describe('lookupByISBN', () => {
  it('returns the largest available cover from the books API', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          'ISBN:9780140449136': {
            title: 'Crime and Punishment',
            authors: [{ name: 'Fyodor Dostoevsky' }],
            number_of_pages: 518,
            cover: {
              small: 'https://covers.openlibrary.org/b/id/1-S.jpg',
              medium: 'https://covers.openlibrary.org/b/id/1-M.jpg',
              large: 'https://covers.openlibrary.org/b/id/1-L.jpg',
            },
          },
        }),
      })),
    )

    const meta = await lookupByISBN('978-0-14-044913-6')
    expect(meta?.title).toBe('Crime and Punishment')
    expect(meta?.cover).toBe('https://covers.openlibrary.org/b/id/1-L.jpg')
  })

  it('falls back to medium cover when large is missing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          'ISBN:9780140449136': {
            title: 'Crime and Punishment',
            cover: {
              medium: 'https://covers.openlibrary.org/b/id/1-M.jpg',
            },
          },
        }),
      })),
    )
    const meta = await lookupByISBN('9780140449136')
    expect(meta?.cover).toBe('https://covers.openlibrary.org/b/id/1-M.jpg')
  })

  it('returns null when no provider knows the ISBN', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => ({}) })),
    )
    expect(await lookupByISBN('9785171189035')).toBeNull()
  })

  it('prefers Google Books when its key is configured', async () => {
    vi.stubEnv('VITE_GOOGLE_BOOKS_KEY', 'test-key')
    const urls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        urls.push(String(input))
        return jsonResponse({
          items: [
            {
              volumeInfo: {
                title: 'Crime and Punishment',
                authors: ['Fyodor Dostoevsky'],
                pageCount: 518,
                imageLinks: { thumbnail: 'http://books.google.com/cover.jpg' },
              },
            },
          ],
        })
      }),
    )
    const meta = await lookupByISBN('9780140449136')
    expect(meta).toMatchObject({
      title: 'Crime and Punishment',
      pages: 518,
      cover: 'https://books.google.com/cover.jpg',
      source: 'google',
    })
    expect(urls).toHaveLength(1)
    expect(urls[0]).toContain('googleapis.com')
    expect(urls[0]).toContain('key=test-key')
  })

  it('falls back to Internet Archive when Open Library misses the ISBN', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input)
        if (url.includes('archive.org')) {
          return jsonResponse({
            response: {
              docs: [
                {
                  identifier: 'idiot-1904',
                  title: 'Идиот',
                  creator: ['Фёдор Достоевский'],
                  year: 1904,
                },
              ],
            },
          })
        }
        return jsonResponse({})
      }),
    )
    const meta = await lookupByISBN('9780140449136')
    expect(meta).toMatchObject({
      title: 'Идиот',
      author: 'Фёдор Достоевский',
      year: 1904,
      cover: 'https://archive.org/services/img/idiot-1904',
      source: 'archive',
    })
  })
})
