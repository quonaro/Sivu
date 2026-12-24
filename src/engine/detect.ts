// Pure-JS mirror of engine/detect.go. Keep both sides in lockstep: the
// fixtures in engine/testdata are the contract.

/** Axis-aligned region of an image, in pixels. */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** Smallest frame side the detector looks at. */
const MIN_FRAME = 16
/** Weakest edge that still counts as a boundary, in grey levels per pixel. */
const MIN_CONTRAST = 4
/** Grey-level step a single pixel row needs to count as part of an edge. */
const EDGE_STEP = 6
/** How much of an edge's length must show the step, in percent. */
const MIN_COVER = 30
/** Spine or portrait cover height / width, in percent, before the horizontal edges are trusted. */
const SPINE_ASPECT = 120
/**
 * How far from the middle of the frame an edge may sit, in percent of the
 * frame: a spine sits in the narrow guide while a front/back cover fills a
 * much wider portrait frame, so the search has to reach both outlines.
 */
const PAIR_REACH = 46
/**
 * How far the middle of the found box may sit from the middle of the frame,
 * in percent: the user aims at the guide.
 */
const CENTER_SLACK = 25
/** Smallest box worth calling a book, in percent of the frame. */
const MIN_WIDTH = 10
const MIN_HEIGHT = 25

/**
 * What one axis of a frame looks like: the signed grey-level step summed over
 * the axis (positive where the image gets brighter) and how many rows
 * (columns) actually show an edge at each position.
 */
interface EdgeProfile {
  signed: number[]
  cover: number[]
}

/**
 * Finds the most likely book in a grayscale frame, whether it is a narrow spine
 * or a wider front/back cover. gray holds width*height pixels, row-major; the
 * rect is in pixels and fits inside the frame. Returns null when the frame has
 * no convincing edges.
 */
export function detectBook(gray: ArrayLike<number>, width: number, height: number): Rect | null {
  if (width < MIN_FRAME || height < MIN_FRAME || gray.length < width * height) return null
  const x = strongestPair(
    columnProfile(gray, width, height),
    Math.floor(width / 8),
    Math.floor((width * 3) / 4),
    height,
    Math.floor((width * PAIR_REACH) / 100),
  )
  if (!x) return null
  // Top and bottom are only trusted when they make a spine-like shape:
  // a book running past the frame keeps the full height instead.
  const y = strongestPair(
    rowProfile(gray, width, height, x.start, x.end),
    Math.floor(height / 5),
    height,
    x.end - x.start,
    0,
  )
  if (!y || (y.end - y.start) * 100 < (x.end - x.start) * SPINE_ASPECT) {
    return plausible(x.start, x.end, 0, height, width, height)
      ? { x: x.start, y: 0, w: x.end - x.start, h: height }
      : null
  }
  if (!plausible(x.start, x.end, y.start, y.end, width, height)) return null
  return { x: x.start, y: y.start, w: x.end - x.start, h: y.end - y.start }
}

/**
 * Rejects boxes that are too small or too far from the middle to be the book
 * the user is aiming at; the guide frame sits in the middle, so a sliver in a
 * corner is furniture or a pattern.
 */
function plausible(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  width: number,
  height: number,
): boolean {
  if ((x1 - x0) * 100 < width * MIN_WIDTH || (y1 - y0) * 100 < height * MIN_HEIGHT) return false
  if (Math.abs(x0 + x1 - width) * 100 > width * 2 * CENTER_SLACK) return false
  return Math.abs(y0 + y1 - height) * 100 <= height * 2 * CENTER_SLACK
}

/**
 * Converts RGBA pixels (as returned by canvas getImageData) to grayscale,
 * the only format the detector reads.
 */
export function toGray(rgba: ArrayLike<number>, width: number, height: number): Uint8Array {
  const gray = new Uint8Array(width * height)
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
    gray[i] = Math.floor((rgba[j] * 299 + rgba[j + 1] * 587 + rgba[j + 2] * 114) / 1000)
  }
  return gray
}

/**
 * Sums the signed horizontal step of every column: a column where the image
 * gets brighter to the right is positive, a column that turns darker is
 * negative, a column of text or texture is near zero.
 */
function columnProfile(gray: ArrayLike<number>, width: number, height: number): EdgeProfile {
  const signed = new Array<number>(width).fill(0)
  const cover = new Array<number>(width).fill(0)
  for (let y = 1; y < height - 1; y++) {
    const row = y * width
    for (let x = 1; x < width - 1; x++) {
      const step = gray[row + x + 1] - gray[row + x - 1]
      signed[x] += step
      if (Math.abs(step) >= EDGE_STEP) cover[x]++
    }
  }
  return { signed, cover }
}

/**
 * columnProfile turned sideways, summed over the columns in [from, to) so the
 * book's own width decides what the top and bottom look like.
 */
function rowProfile(
  gray: ArrayLike<number>,
  width: number,
  height: number,
  from: number,
  to: number,
): EdgeProfile {
  const start = Math.max(1, from)
  const end = Math.min(width - 1, to)
  const signed = new Array<number>(height).fill(0)
  const cover = new Array<number>(height).fill(0)
  for (let y = 1; y < height - 1; y++) {
    const above = (y - 1) * width
    const below = (y + 1) * width
    let sum = 0
    let shown = 0
    for (let x = start; x < end; x++) {
      const step = gray[below + x] - gray[above + x]
      sum += step
      if (Math.abs(step) >= EDGE_STEP) shown++
    }
    signed[y] = sum
    cover[y] = shown
  }
  return { signed, cover }
}

/**
 * Picks the two strongest entries of opposite sign that straddle the middle of
 * the profile, at least minSpan and at most maxSpan apart and, when reach is
 * positive, no further than reach from the middle. count is the number of
 * pixels behind each entry: a pair fainter than MIN_CONTRAST per pixel, or one
 * that only shows along a sliver of its length, is not a boundary.
 */
function strongestPair(
  edges: EdgeProfile,
  minSpan: number,
  maxSpan: number,
  count: number,
  reach: number,
): { start: number; end: number } | null {
  const profile = edges.signed
  const n = profile.length
  const center = Math.floor(n / 2)
  const minGap = Math.max(1, minSpan)
  const maxGap = Math.min(n - 2, maxSpan)
  if (maxGap < minGap) return null
  const lo = reach > 0 ? Math.max(1, center - reach) : 1
  const hi = reach > 0 ? Math.min(n - 2, center + reach) : n - 2
  let best = -1
  let start = 0
  let end = 0
  for (let a = lo; a < center; a++) {
    const pa = profile[a]
    if (pa === 0) continue
    for (let b = a + minGap; b <= hi && b - a <= maxGap; b++) {
      const pb = profile[b]
      if (b <= center || pb === 0 || sameSign(pa, pb)) continue
      const score = pairScore(pa, pb)
      if (score > best) {
        best = score
        start = a
        end = b
      }
    }
  }
  if (best <= 0) return null
  const weak = Math.min(Math.abs(profile[start]), Math.abs(profile[end]))
  if (weak < count * MIN_CONTRAST) return null
  if (Math.min(edges.cover[start], edges.cover[end]) < (count * MIN_COVER) / 100) return null
  return { start, end }
}

/**
 * Tells whether two profile entries point the same way: a boundary has the
 * image getting brighter on one side and darker on the other.
 */
function sameSign(a: number, b: number): boolean {
  return a < 0 ? b < 0 : b >= 0
}

/**
 * Favours two edges of similar strength: one strong edge paired with a faint
 * one is usually a coincidence.
 */
function pairScore(a: number, b: number): number {
  const low = Math.min(Math.abs(a), Math.abs(b))
  const high = Math.max(Math.abs(a), Math.abs(b))
  return 3 * low + high
}
