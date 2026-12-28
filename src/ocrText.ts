// Pure OCR postprocessing: greedy CTC decoding and picking the title/author
// out of the recognized spine lines. Covered by src/ocrText.test.ts.

import { fixHomoglyphs, normalizeForSearch } from './bookMatch'

export interface CtcResult {
  text: string
  confidence: number
}

/**
 * Greedy CTC decode of a [frames, classes] probability table. Class 0 is the
 * CTC blank, classes 1..dict.length map to dict, and the last class is space.
 */
export function ctcDecode(
  probs: ArrayLike<number>,
  frames: number,
  classes: number,
  dict: string[],
): CtcResult {
  if (frames < 1 || classes < 2 || probs.length < frames * classes) {
    return { text: '', confidence: 0 }
  }
  let text = ''
  let prev = 0
  let confSum = 0
  let confCount = 0
  for (let t = 0; t < frames; t++) {
    const offset = t * classes
    let best = 0
    let bestIdx = 0
    for (let c = 0; c < classes; c++) {
      const v = probs[offset + c]
      if (v > best) {
        best = v
        bestIdx = c
      }
    }
    if (bestIdx !== prev && bestIdx !== 0) {
      if (bestIdx === dict.length + 1) text += ' '
      else if (bestIdx >= 1 && bestIdx <= dict.length) text += dict[bestIdx - 1]
      confSum += Math.max(0, Math.min(1, best))
      confCount++
    }
    prev = bestIdx
  }
  return {
    text: cleanLine(text),
    confidence: confCount > 0 ? confSum / confCount : 0,
  }
}

/** One recognized line of spine text with its confidence and line height. */
export interface RecognizedLine {
  text: string
  confidence: number
  /** Glyph height of the line in the horizontal OCR frame, in pixels. */
  fontSize: number
  vertical?: boolean
}

export interface SpineRead {
  title: string
  author: string
  /** All recognized lines joined in reading order, for a search query. */
  text: string
  confidence: number
}

/** Drops extra whitespace and punctuation-only noise; keeps letters/digits. */
export function cleanLine(text: string): string {
  return fixHomoglyphs(text)
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—.,:;!?()"'«»]+|[\s\-–—.,:;!?()"'«»]+$/g, '')
    .trim()
}

/** Publisher imprints and series marks that are not title or author. */
const IMPRINT_HEAD = /^(?:издательство|изд-во|изд\.|publishing|publishers?)(?:\s|$)/i
const IMPRINTS = new Set(
  [
    'аст',
    'эксмо',
    'азбука',
    'аттикус',
    'альпина',
    'альпина паблишер',
    'миф',
    'манн иванов и фербер',
    'самокат',
    'росмэн',
    'дрофа',
    'просвещение',
    'вентана-граф',
    'феникс',
    'центрполиграф',
    'астрель',
    'аст-пресс',
    'эксмо-пресс',
    'лениздат',
    'амфора',
    'иностранка',
    'редакция елены шубиной',
    'аванта',
    'махаон',
    'эгмонт',
    'стрекоза',
    'мелик-пашаев',
    'энас-книга',
    'clever',
    'робинс',
    'лабиринт',
    'колибри',
    'corpus',
  ].map((name) => normalizeForSearch(name)),
)

/** True for a line that is just a publisher imprint or series mark. */
export function isImprintLine(text: string): boolean {
  const line = cleanLine(text)
  if (!line) return false
  if (IMPRINT_HEAD.test(line)) return true
  return IMPRINTS.has(normalizeForSearch(line))
}

function lettersCount(text: string): number {
  const matches = text.match(/[\p{L}\p{N}]/gu)
  return matches ? matches.length : 0
}

export interface TextBoxLike {
  x: number
  y: number
  w: number
  h: number
  score?: number
}

function overlapShare(a: TextBoxLike, b: TextBoxLike): number {
  const x0 = Math.max(a.x, b.x)
  const y0 = Math.max(a.y, b.y)
  const x1 = Math.min(a.x + a.w, b.x + b.w)
  const y1 = Math.min(a.y + a.h, b.y + b.h)
  if (x1 <= x0 || y1 <= y0) return 0
  const intersection = (x1 - x0) * (y1 - y0)
  const smaller = Math.min(a.w * a.h, b.w * b.h)
  return smaller > 0 ? intersection / smaller : 0
}

/**
 * Drops tiny and duplicate detector boxes (overlapping the same line), keeps
 * the top `limit` in reading order. Reading order matters for title/author
 * selection and keeps the number of recognizer runs bounded.
 */
export function selectTextBoxes<T extends TextBoxLike>(regions: T[], limit = 8): T[] {
  const valid = regions.filter((r) => r.w >= 6 && r.h >= 6)
  const byQuality = [...valid].sort(
    (a, b) => (b.score ?? b.w * b.h) - (a.score ?? a.w * a.h) || b.w * b.h - a.w * a.h,
  )
  const kept: T[] = []
  for (const box of byQuality) {
    if (kept.some((other) => overlapShare(other, box) > 0.55)) continue
    kept.push(box)
  }
  return kept.sort((a, b) => a.y - b.y || a.x - b.x).slice(0, limit)
}

/** Smallest mean confidence a recognized line needs to be trusted. */
export const MIN_LINE_CONFIDENCE = 0.45

/**
 * Turns recognized lines (already in reading order) into the form fields: the
 * largest/most confident line becomes the title, the rest the author. Font
 * size dominates so a long author line does not beat a short, larger title.
 * Null when nothing readable was found.
 */
export function parseSpineRead(lines: RecognizedLine[]): SpineRead | null {
  const kept: RecognizedLine[] = []
  for (const line of lines) {
    const text = cleanLine(line.text)
    if (lettersCount(text) < 2) continue
    if (!Number.isFinite(line.confidence) || line.confidence < MIN_LINE_CONFIDENCE) continue
    kept.push({ ...line, text })
  }
  if (!kept.length) return null
  // Imprint lines are dropped so they do not become the author or pollute the
  // search query; if the photo only has an imprint-like line, keep it as a
  // last resort instead of returning null.
  const usable = kept.filter((line) => !isImprintLine(line.text))
  const selected = usable.length ? usable : kept
  let best = 0
  let bestScore = -1
  for (let i = 0; i < selected.length; i++) {
    const line = selected[i]
    const font = Math.max(1, line.fontSize)
    const length = Math.min(40, line.text.length)
    const score = font * font * line.confidence * (1 + length / 40)
    if (score > bestScore) {
      bestScore = score
      best = i
    }
  }
  const title = selected[best].text
  const author = selected
    .filter((_, i) => i !== best)
    .map((line) => line.text)
    .join(' ')
  const text = selected.map((line) => line.text).join(' ')
  let weighted = 0
  let weight = 0
  for (const line of selected) {
    const w = Math.max(1, line.text.length)
    weighted += line.confidence * w
    weight += w
  }
  return {
    title,
    author: author || '',
    text,
    confidence: weight > 0 ? weighted / weight : 0,
  }
}

/** Confidence a fast OCR pass needs before a slower model is skipped. */
export const QUALITY_CASCADE_CONFIDENCE = 0.8

function readScore(read: SpineRead | null): number {
  if (!read) return -1
  return read.confidence + Math.min(40, read.text.length) * 0.001
}

/**
 * Picks the more trustworthy of two reads of the same image (for example the
 * tiny model and the small fallback), preferring confidence and then a fuller
 * transcript. Null when both failed.
 */
export function pickBetterRead(
  first: SpineRead | null,
  second: SpineRead | null,
): SpineRead | null {
  if (!first) return second
  if (!second) return first
  return readScore(second) > readScore(first) ? second : first
}

/**
 * Search queries to try from most to least specific: title+author, title only,
 * then all recognized text. Duplicates after normalization are dropped.
 */
export function searchQueries(read: SpineRead): string[] {
  const title = cleanLine(read.title)
  const author = cleanLine(read.author)
  const candidates = [[title, author].filter(Boolean).join(' '), title, cleanLine(read.text)]
  const seen = new Set<string>()
  const out: string[] = []
  for (const candidate of candidates) {
    const query = cleanLine(candidate)
    const key = normalizeForSearch(query)
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(query)
  }
  return out
}
