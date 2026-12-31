// Post-processing of a freshly cropped book photo: learned restoration for
// covers and spines, plus alignment to the book's other stored sides.

import { matchSideTo } from './harmonize'
import { restoreCover, restoreSpine } from './restore'
import type { Book, PhotoSide } from './types'

/** Restores a cropped photo with the model; failure keeps the classic crop. */
export async function enhancePhoto(side: PhotoSide, dataUrl: string): Promise<string> {
  const restored = side === 'spine' ? await restoreSpine(dataUrl) : await restoreCover(dataUrl)
  return restored || dataUrl
}

/** Aligns a replacement photo's brightness/colour to the book's other sides. */
export async function alignReplacement(
  book: Book | undefined,
  side: PhotoSide,
  dataUrl: string,
): Promise<string> {
  if (!book) return dataUrl
  const references =
    side === 'front'
      ? [book.coverBack, book.spine]
      : side === 'back'
        ? [book.cover, book.spine]
        : [book.cover, book.coverBack]
  const present = references.filter((value): value is string => !!value)
  if (!present.length) return dataUrl
  return matchSideTo(dataUrl, present)
}
