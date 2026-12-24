import { readImageFile } from './imageFile'

export type CoverSize = 'S' | 'M' | 'L'

const COVER_HOST = 'https://covers.openlibrary.org/b/id/'

/** Open Library cover URL for a cover id (defaults to the larger edition scan). */
export function openLibraryCoverUrl(id: number | string, size: CoverSize = 'L'): string {
  return `${COVER_HOST}${id}-${size}.jpg`
}

/**
 * Open Library sometimes lacks the large scan while a medium/small one exists;
 * try the other sizes of the same cover before giving up.
 */
export function coverCandidates(url: string): string[] {
  const match = url.match(/^https?:\/\/covers\.openlibrary\.org\/b\/id\/(\d+)-[SML]\.jpg(?:\?.*)?$/)
  if (!match) return [url]
  return (['L', 'M', 'S'] as const).map((size) => openLibraryCoverUrl(match[1], size))
}

async function fetchImageBlob(url: string, timeoutMs: number): Promise<Blob | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, { signal: controller.signal })
    if (!res.ok) return null
    const type = res.headers?.get?.('content-type') ?? ''
    if (type && !type.startsWith('image/')) return null
    const blob = await res.blob()
    if (!blob.size || blob.size > 5_000_000) return null
    return blob
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Download a cover into a compact data URL so the book stays usable offline,
 * mirroring the local-first rule that photos live in the book row.
 */
export async function downloadCover(
  url: string,
  maxSide = 640,
  timeoutMs = 8000,
): Promise<string | null> {
  for (const candidate of coverCandidates(url)) {
    const blob = await fetchImageBlob(candidate, timeoutMs)
    if (!blob) continue
    try {
      return await readImageFile(blob, maxSide)
    } catch {
      return null
    }
  }
  return null
}
