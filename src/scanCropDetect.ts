import { detectBook as detectSubject, detectSivuBook, detectSpine } from './ocr'
import type { DetectModel } from './types'
import type { Region } from './engine/spine'

type Area = { x: number; y: number; w: number; h: number }

function coversEnough(region: Region, width: number, height: number): boolean {
  return (region.w * region.h) / (width * height) >= 0.01
}

/**
 * Picks the detector path for a scan/crop refinement. Scanning and photo
 * replacement share it: a one-shot photo (or a cover held in the live scanner)
 * shows a whole cover or spine, so saliency comes first for every profile and
 * text detection stays as a checked fallback. The Sivu OBB model runs first in
 * its profile; tiny results that would crop a single logo or line of print are
 * rejected before they can replace the aim.
 */
export async function detectForPhoto(
  model: DetectModel,
  source: CanvasImageSource,
  width: number,
  height: number,
  area: Area | undefined,
) {
  if (model === 'sivu') {
    const own = await detectSivuBook(source, width, height, area).catch(() => null)
    if (own && coversEnough(own, width, height)) return own
  }
  const book = await detectSubject(source, width, height, area, 'balanced').catch(() => null)
  if (book && coversEnough(book, width, height)) return book
  const text = await detectSpine(source, width, height, area, model).catch(() => null)
  if (text && coversEnough(text, width, height)) return text
  return null
}

/**
 * The scan flow used to play a different, spine-first profile ordering than
 * cover replacement. Keeping the name as an alias makes the scanner and the
 * edit-crop dialog recognize front/back covers and spines the same way.
 */
export const detectForCrop = detectForPhoto
