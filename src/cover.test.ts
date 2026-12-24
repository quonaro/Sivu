import { afterEach, describe, expect, it, vi } from 'vitest'
import { coverCandidates, downloadCover, openLibraryCoverUrl } from './cover'

vi.mock('./imageFile', () => ({
  readImageFile: vi.fn(async () => 'data:image/webp;base64,downloaded'),
}))

function response(ok: boolean, type = 'image/jpeg'): Response {
  return {
    ok,
    headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? type : null) },
    blob: async () => new Blob(['cover'], { type }),
  } as unknown as Response
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Open Library covers', () => {
  it('builds cover URLs for each size', () => {
    expect(openLibraryCoverUrl(12345)).toBe('https://covers.openlibrary.org/b/id/12345-L.jpg')
    expect(openLibraryCoverUrl(12345, 'M')).toBe('https://covers.openlibrary.org/b/id/12345-M.jpg')
  })

  it('falls back from the large scan to medium and small', () => {
    expect(coverCandidates('https://covers.openlibrary.org/b/id/42-L.jpg')).toEqual([
      'https://covers.openlibrary.org/b/id/42-L.jpg',
      'https://covers.openlibrary.org/b/id/42-M.jpg',
      'https://covers.openlibrary.org/b/id/42-S.jpg',
    ])
    expect(coverCandidates('https://example.com/cover.jpg')).toEqual([
      'https://example.com/cover.jpg',
    ])
  })

  it('downloads the first available cover into a data URL', async () => {
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url)
        return url.endsWith('-L.jpg') ? response(false) : response(true)
      }),
    )
    const data = await downloadCover('https://covers.openlibrary.org/b/id/42-L.jpg')
    expect(data).toBe('data:image/webp;base64,downloaded')
    expect(calls).toEqual([
      'https://covers.openlibrary.org/b/id/42-L.jpg',
      'https://covers.openlibrary.org/b/id/42-M.jpg',
    ])
  })

  it('returns null when the network fails or the response is not an image', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline')
      }),
    )
    expect(await downloadCover('https://example.com/a.jpg')).toBeNull()

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => response(true, 'text/html')),
    )
    expect(await downloadCover('https://example.com/a.jpg')).toBeNull()
  })
})
