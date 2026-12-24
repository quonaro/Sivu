// Pure OCR postprocessing: greedy CTC decoding and picking the title/author
// out of the recognized spine lines. Covered by src/ocrText.test.ts.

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
  return text
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—.,:;!?()"'«»]+|[\s\-–—.,:;!?()"'«»]+$/g, '')
    .trim()
}

function lettersCount(text: string): number {
  const matches = text.match(/[\p{L}\p{N}]/gu)
  return matches ? matches.length : 0
}

/** Smallest mean confidence a recognized line needs to be trusted. */
export const MIN_LINE_CONFIDENCE = 0.45

/**
 * Turns recognized lines (already in reading order) into the form fields: the
 * largest/most confident line becomes the title, the rest the author. Null
 * when nothing readable was found.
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
  let best = 0
  let bestScore = -1
  for (let i = 0; i < kept.length; i++) {
    const line = kept[i]
    const score = Math.max(1, line.fontSize) * Math.min(40, line.text.length) * line.confidence
    if (score > bestScore) {
      bestScore = score
      best = i
    }
  }
  const title = kept[best].text
  const author = kept
    .filter((_, i) => i !== best)
    .map((line) => line.text)
    .join(' ')
  const text = kept.map((line) => line.text).join(' ')
  let weighted = 0
  let weight = 0
  for (const line of kept) {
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
