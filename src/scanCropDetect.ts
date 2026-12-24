import { detectBook as detectSubject, detectSivuBook, detectSpine } from './ocr'
import type { DetectModel } from './types'
import type { Region } from './engine/spine'

type Area = { x: number; y: number; w: number; h: number }

function coversEnough(region: Region, width: number, height: number): boolean {
  return (region.w * region.h) / (width * height) >= 0.01
}

/**
 * Picks the on-device detector path for the crop refinement according to the
 * detection quality setting. Quality tries text first and keeps saliency as
 * the fallback; speed skips saliency altogether; balanced keeps the main
 * subject as the default and falls back to text; Sivu runs our own OBB model
 * first and falls back to the balanced pipeline when it is unavailable or
 * finds nothing.
 */
export async function detectForCrop(
  model: DetectModel,
  source: CanvasImageSource,
  width: number,
  height: number,
  area: Area | undefined,
) {
  if (model === 'speed') {
    return detectSpine(source, width, height, area, model).catch(() => null)
  }
  if (model === 'quality') {
    const text = await detectSpine(source, width, height, area, model).catch(() => null)
    return text ?? detectSubject(source, width, height, area, model).catch(() => null)
  }
  if (model === 'sivu') {
    const own = await detectSivuBook(source, width, height, area).catch(() => null)
    if (own) return own
    const book = await detectSubject(source, width, height, area, 'balanced').catch(() => null)
    return book ?? detectSpine(source, width, height, area, 'balanced').catch(() => null)
  }
  const book = await detectSubject(source, width, height, area, model).catch(() => null)
  return book ?? detectSpine(source, width, height, area, model).catch(() => null)
}

/**
 * Picks the detector path for replacing a cover or spine photo. Saliency
 * comes first for every profile: a one-shot replacement photo shows a whole
 * cover or spine, and the text detector alone latches onto a narrow printed
 * title strip or a stitched text cluster instead of the book face. Saliency
 * runs with the balanced edge-snapping resolution, which keeps the whole
 * cover on plain bright covers where the higher quality edge frame can snap
 * the top side to an inner title block. Text detection stays as a fallback,
 * rejecting tiny results that would crop a single logo or line of print.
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
