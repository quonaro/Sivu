// Re-runs restoration and cross-side alignment on an existing book's photos.
// Used by the book sheet action so older scans get the spine restoration and
// side matching that new scans receive automatically.

import { harmonizeSides } from './harmonize'
import { enhancePhoto } from './scanPhotos'
import type { Book } from './types'

export interface PhotoEnhancement {
  cover?: string
  coverBack?: string
  spine?: string
  changed: boolean
}

export async function enhanceBookPhotos(
  book: Pick<Book, 'cover' | 'coverBack' | 'spine'>,
): Promise<PhotoEnhancement> {
  const restoredSpine = book.spine ? await enhancePhoto('spine', book.spine) : undefined
  const sides = await harmonizeSides({
    cover: book.cover || undefined,
    coverBack: book.coverBack || undefined,
    spine: restoredSpine,
  })
  const cover = sides.cover || undefined
  const coverBack = sides.coverBack || undefined
  const spine = sides.spine || undefined
  const changed =
    cover !== (book.cover || undefined) ||
    coverBack !== (book.coverBack || undefined) ||
    spine !== (book.spine || undefined)
  return { cover, coverBack, spine, changed }
}
