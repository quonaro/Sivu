// Crop geometry: turns a saliency mask into a tight, possibly tilted
// quadrilateral and snaps its four sides to the real edges of the photo.
//
// A spine is a long, slightly slanted rectangle: its axis-aligned bounding box
// always picks up background in the corners, so the crop has to be a quad, not
// a rect. The mask gives the rough corners; edge snapping then tightens each
// side to the surface change between the book and whatever is behind it.

import type { Point, Quad } from '../warp'

/** Result of fitting a quad to the largest mask region. */
export interface MaskQuad {
  /** Corners in mask pixels, clockwise from the top left. */
  quad: Quad
  /** Number of mask pixels in the region. */
  area: number
  /** Axis-aligned bounding box of the region, in mask pixels. */
  box: { x: number; y: number; w: number; h: number }
}

/** A line p = a * t + b in the coordinates of the side being fitted. */
interface Line {
  a: number
  b: number
}

interface SidePoint {
  t: number
  p: number
}

/**
 * Finds the largest connected region of a probability map (0..255) above
 * threshold and fits a quadrilateral to its actual shape: the left and right
 * sides are fitted through the row extents, the top and bottom through the
 * column extents, and neighbouring sides are intersected. Returns null when
 * nothing is above the threshold.
 */
export function maskQuad(
  mask: ArrayLike<number>,
  width: number,
  height: number,
  threshold = 128,
): MaskQuad | null {
  if (width < 1 || height < 1 || mask.length < width * height) return null
  const labels = new Int32Array(width * height)
  const stack: number[] = []
  let label = 0
  let bestLabel = 0
  let bestArea = 0
  let bestMass = 0
  for (let start = 0; start < labels.length; start++) {
    if (labels[start] !== 0 || mask[start] < threshold) continue
    label++
    labels[start] = label
    stack.length = 0
    stack.push(start)
    let count = 0
    let mass = 0
    while (stack.length > 0) {
      const i = stack.pop() as number
      const x = i % width
      const y = (i - x) / width
      count++
      mass += mask[i]
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= height) continue
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          if (nx < 0 || nx >= width) continue
          const j = ny * width + nx
          if (labels[j] === 0 && mask[j] >= threshold) {
            labels[j] = label
            stack.push(j)
          }
        }
      }
    }
    // Score by saliency mass rather than raw pixel count: a confident object
    // beats a larger faint background blob stretched by the sigmoid tail.
    if (mass > bestMass || (mass === bestMass && count > bestArea)) {
      bestMass = mass
      bestArea = count
      bestLabel = label
    }
  }
  if (bestLabel === 0) return null
  return fitMask(labels, width, height, bestLabel, bestArea)
}

/** Fits the tilted sides to one already-labelled mask component. */
function fitMask(
  labels: Int32Array,
  width: number,
  height: number,
  target: number,
  area: number,
): MaskQuad {
  const rowMin = new Int32Array(height).fill(-1)
  const rowMax = new Int32Array(height).fill(-1)
  const colMin = new Int32Array(width).fill(-1)
  const colMax = new Int32Array(width).fill(-1)
  let minX = width
  let maxX = -1
  let minY = height
  let maxY = -1
  for (let i = 0; i < labels.length; i++) {
    if (labels[i] !== target) continue
    const x = i % width
    const y = (i - x) / width
    if (rowMin[y] < 0 || x < rowMin[y]) rowMin[y] = x
    if (rowMax[y] < 0 || x > rowMax[y]) rowMax[y] = x
    if (colMin[x] < 0 || y < colMin[x]) colMin[x] = y
    if (colMax[x] < 0 || y > colMax[x]) colMax[x] = y
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  const x0 = minX
  const x1 = maxX + 1
  const y0 = minY
  const y1 = maxY + 1
  const box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
  const fallback: Quad = [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ]
  // The mask is a blob: its extreme rows/columns are rounded or ragged, so
  // fit the side lines over the middle of the component and extrapolate.
  const rowPad = Math.max(1, Math.floor((y1 - y0) * 0.12))
  const colPad = Math.max(1, Math.floor((x1 - x0) * 0.12))
  const leftPts: { t: number; p: number }[] = []
  const rightPts: { t: number; p: number }[] = []
  for (let y = y0 + rowPad; y <= maxY - rowPad; y++) {
    if (rowMin[y] < 0) continue
    leftPts.push({ t: y, p: rowMin[y] })
    rightPts.push({ t: y, p: rowMax[y] + 1 })
  }
  const topPts: { t: number; p: number }[] = []
  const bottomPts: { t: number; p: number }[] = []
  for (let x = x0 + colPad; x <= maxX - colPad; x++) {
    if (colMin[x] < 0) continue
    topPts.push({ t: x, p: colMin[x] })
    bottomPts.push({ t: x, p: colMax[x] + 1 })
  }
  let left = fitRobustLine(leftPts, { a: 0, b: x0 })
  let right = fitRobustLine(rightPts, { a: 0, b: x1 })
  let top = fitRobustLine(topPts, { a: 0, b: y0 })
  let bottom = fitRobustLine(bottomPts, { a: 0, b: y1 })
  // A spine is tall and near vertical: a side slope beyond 1 is a sign the
  // fit latched onto a different axis or a ragged blob.
  if (Math.abs(left.a) > 1 || Math.abs(right.a) > 1) {
    left = { a: 0, b: left.b }
    right = { a: 0, b: right.b }
  }
  if (Math.abs(top.a) > 1 || Math.abs(bottom.a) > 1) {
    top = { a: 0, b: top.b }
    bottom = { a: 0, b: bottom.b }
  }
  const quad = intersectQuad(left, right, top, bottom, width, height)
  if (!quad || !convexQuad(quad)) return { quad: fallback, area, box }
  return { quad, area, box }
}

/** Fits p = a * t + b, keeping the line supported by the most points. */
function fitRobustLine(points: { t: number; p: number }[], fallback: Line): Line {
  if (points.length < 2) return fallback
  const stride = Math.max(1, Math.ceil(points.length / 48))
  const sample = points.filter((_, i) => i % stride === 0)
  const tol = 1.5
  let bestCount = 0
  let bestErr = Number.POSITIVE_INFINITY
  let bestLine: Line | null = null
  for (let i = 0; i < sample.length; i++) {
    for (let j = i + 1; j < sample.length; j++) {
      const dt = sample[j].t - sample[i].t
      if (Math.abs(dt) < 2) continue
      const a = (sample[j].p - sample[i].p) / dt
      // A spine side is within ~40° of vertical and its top/bottom edge
      // within ~40° of horizontal; steeper lines here are corners or noise.
      if (Math.abs(a) > 0.8) continue
      const line = { a, b: sample[i].p - a * sample[i].t }
      let count = 0
      let err = 0
      for (const pt of sample) {
        const res = Math.abs(pt.p - (line.a * pt.t + line.b))
        if (res <= tol) {
          count++
          err += res
        }
      }
      if (count > bestCount || (count === bestCount && err < bestErr)) {
        bestCount = count
        bestErr = err
        bestLine = line
      }
    }
  }
  if (!bestLine || bestCount < Math.min(3, points.length)) return fallback
  const line = bestLine
  const inliers = points.filter((pt) => Math.abs(pt.p - (line.a * pt.t + line.b)) <= tol + 0.75)
  return leastSquares(inliers) ?? line
}

function leastSquares(points: { t: number; p: number }[]): Line | null {
  let mt = 0
  let mp = 0
  for (const pt of points) {
    mt += pt.t
    mp += pt.p
  }
  const n = points.length
  mt /= n
  mp /= n
  let num = 0
  let den = 0
  for (const pt of points) {
    const dt = pt.t - mt
    num += dt * (pt.p - mp)
    den += dt * dt
  }
  const a = den > 1e-9 ? num / den : 0
  return { a, b: mp - a * mt }
}

/**
 * Intersects a vertical pair (x = a*y + b) with a horizontal pair
 * (y = a*x + b), yielding corners clockwise from the top left.
 */
function intersectQuad(
  left: Line,
  right: Line,
  top: Line,
  bottom: Line,
  width: number,
  height: number,
): Quad | null {
  const corner = (v: Line, h: Line): Point | null => {
    const den = 1 - v.a * h.a
    if (Math.abs(den) < 1e-6) return null
    const x = (v.a * h.b + v.b) / den
    const y = h.a * x + h.b
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null
    return {
      x: Math.min(width, Math.max(0, x)),
      y: Math.min(height, Math.max(0, y)),
    }
  }
  const tl = corner(left, top)
  const tr = corner(right, top)
  const br = corner(right, bottom)
  const bl = corner(left, bottom)
  if (!tl || !tr || !br || !bl) return null
  return [tl, tr, br, bl]
}

/**
 * Snaps the sides of a rough quad to the image's colour edges. Each side is
 * searched within a share of the spine's own width, sampled along its length,
 * and fitted as a straight line through the strongest nearby colour steps, so
 * a tilted spine gets a tilted crop instead of a loose bounding box. Sides
 * without a convincing straight edge keep their current line.
 */
export function refineQuad(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  quad: Quad,
  spread = 1,
): Quad {
  if (width < 8 || height < 8 || rgba.length < width * height * 4) return quad
  if (!convexQuad(quad)) return quad
  const [tl, tr, br, bl] = quad
  const leftLine = lineThrough(tl, bl, true)
  const rightLine = lineThrough(tr, br, true)
  const topLine = lineThrough(tl, tr, false)
  const bottomLine = lineThrough(bl, br, false)
  const widthSpan = Math.hypot(tr.x - tl.x, tr.y - tl.y)
  const heightSpan = Math.hypot(bl.x - tl.x, bl.y - tl.y)
  if (!leftLine || !rightLine || !topLine || !bottomLine || widthSpan < 4 || heightSpan < 4) {
    return quad
  }
  const reachX = Math.max(3, widthSpan * 0.28 * spread)
  const reachY = Math.max(3, heightSpan * 0.22 * spread)
  const left = fitSide(rgba, width, height, tl, bl, leftLine, true, reachX)
  const right = fitSide(rgba, width, height, tr, br, rightLine, true, reachX)
  const top = fitSide(rgba, width, height, tl, tr, topLine, false, reachY)
  const bottom = fitSide(rgba, width, height, bl, br, bottomLine, false, reachY)
  if (left === leftLine && right === rightLine && top === topLine && bottom === bottomLine) {
    return quad
  }
  const refined = intersectQuad(left, right, top, bottom, width, height)
  if (!refined || !convexQuad(refined)) return quad
  return refined
}

/** Line for a side; vertical sides use x = a*y + b, horizontal y = a*x + b. */
function lineThrough(a: Point, b: Point, vertical: boolean): Line | null {
  if (vertical) {
    const dt = b.y - a.y
    if (Math.abs(dt) < 1e-6) return null
    const slope = (b.x - a.x) / dt
    return { a: slope, b: a.x - slope * a.y }
  }
  const dt = b.x - a.x
  if (Math.abs(dt) < 1e-6) return null
  const slope = (b.y - a.y) / dt
  return { a: slope, b: a.y - slope * a.x }
}

/**
 * Fits one side's strongest colour edge as a line. The side runs from a to b;
 * `vertical` tells whether it is searched across columns or across rows.
 */
function fitSide(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  a: Point,
  b: Point,
  initial: Line,
  vertical: boolean,
  reach: number,
): Line {
  const along = vertical ? b.y - a.y : b.x - a.x
  const span = Math.abs(along)
  if (span < 4) return initial
  const midT = (vertical ? a.y + b.y : a.x + b.x) / 2
  const midInitial = initial.a * midT + initial.b
  const samples = Math.max(12, Math.min(28, Math.round(span / 6)))
  const points: SidePoint[] = []
  for (let s = 0; s < samples; s++) {
    // Span almost the whole side: the book's outer boundary runs its full
    // length, while a title block or inner band stops short of the ends.
    const f = 0.05 + (0.9 * (s + 0.5)) / samples
    const t = (vertical ? a.y : a.x) + along * f
    const start = initial.a * t + initial.b
    const fixed = vertical ? Math.round(t) : Math.round(t)
    if (fixed < 0 || (vertical ? fixed >= height : fixed >= width)) continue
    const pos = findEdge(rgba, width, height, fixed, start, reach, vertical, initial, t)
    if (pos >= 0) points.push({ t, p: pos })
  }
  if (points.length < 5) return initial
  return fitEdgeLine(points, initial, reach, midT, midInitial)
}

/** Scans one row (or column) for the closest strong colour edge to start. */
function findEdge(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  fixed: number,
  start: number,
  reach: number,
  vertical: boolean,
  initial: Line,
  t: number,
): number {
  const maxAxis = vertical ? width : height
  const lo = Math.max(1, Math.floor(start - reach))
  const hi = Math.min(maxAxis - 1, Math.ceil(start + reach))
  if (hi < lo) return -1
  let maxMag = 0
  const mags = new Array<number>(hi - lo + 1).fill(0)
  for (let coord = lo; coord <= hi; coord++) {
    const mag = vertical
      ? gradientX(rgba, width, fixed, coord)
      : gradientY(rgba, width, fixed, coord)
    mags[coord - lo] = mag
    if (mag > maxMag) maxMag = mag
  }
  if (maxMag < 10) return -1
  // Smooth tiny jitter by checking the pixel neighbourhood, then take the
  // edge nearest to the initial line among the strong ones.
  const expected = initial.a * t + initial.b
  const need = Math.max(8, maxMag * 0.6)
  let best = -1
  let bestDist = Number.POSITIVE_INFINITY
  for (let coord = lo; coord <= hi; coord++) {
    const i = coord - lo
    const mag = mags[i]
    if (mag < need) continue
    const left = i > 0 ? mags[i - 1] : 0
    const right = i < mags.length - 1 ? mags[i + 1] : 0
    if (mag < left || mag < right) continue
    const dist = Math.abs(coord - expected)
    if (dist < bestDist) {
      bestDist = dist
      best = coord
    }
  }
  return best
}

/** Colour step across the boundary between pixels coord-1 and coord. */
function gradientX(rgba: ArrayLike<number>, width: number, row: number, coord: number): number {
  const i = (row * width + coord - 1) * 4
  const j = i + 4
  const l1 = (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114) / 1000
  const l2 = (rgba[j] * 299 + rgba[j + 1] * 587 + rgba[j + 2] * 114) / 1000
  const r1 = rgba[i] - rgba[i + 1]
  const r2 = rgba[j] - rgba[j + 1]
  const b1 = 2 * rgba[i + 2] - rgba[i] - rgba[i + 1]
  const b2 = 2 * rgba[j + 2] - rgba[j] - rgba[j + 1]
  return Math.abs(l2 - l1) + Math.abs(r2 - r1) / 2 + Math.abs(b2 - b1) / 4
}

/** Colour step across the boundary between pixels row-1 and row. */
function gradientY(rgba: ArrayLike<number>, width: number, col: number, coord: number): number {
  const i = ((coord - 1) * width + col) * 4
  const j = i + width * 4
  const l1 = (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114) / 1000
  const l2 = (rgba[j] * 299 + rgba[j + 1] * 587 + rgba[j + 2] * 114) / 1000
  const r1 = rgba[i] - rgba[i + 1]
  const r2 = rgba[j] - rgba[j + 1]
  const b1 = 2 * rgba[i + 2] - rgba[i] - rgba[i + 1]
  const b2 = 2 * rgba[j + 2] - rgba[j] - rgba[j + 1]
  return Math.abs(l2 - l1) + Math.abs(r2 - r1) / 2 + Math.abs(b2 - b1) / 4
}

/**
 * Fits a straight line through edge samples, keeping the line with the most
 * agreeing rows (or columns) and ignoring scattered text strokes.
 */
function fitEdgeLine(
  points: SidePoint[],
  initial: Line,
  reach: number,
  midT: number,
  midInitial: number,
): Line {
  const tol = 1.75
  const slopeSlack = 0.25
  const slopeMin = initial.a - slopeSlack
  const slopeMax = initial.a + slopeSlack
  const inliersOf = (line: Line): SidePoint[] =>
    points.filter((pt) => Math.abs(pt.p - (line.a * pt.t + line.b)) <= tol)
  let best = { line: initial, count: 0, shift: Number.POSITIVE_INFINITY }
  const consider = (line: Line) => {
    if (line.a < slopeMin || line.a > slopeMax) return
    const shift = Math.abs(line.a * midT + line.b - midInitial)
    if (shift > reach) return
    const inliers = inliersOf(line)
    if (inliers.length < 4) return
    const better =
      inliers.length > best.count || (inliers.length === best.count && shift < best.shift)
    if (better) best = { line, count: inliers.length, shift }
  }
  const minPairs = Math.max(4, Math.ceil(points.length * 0.3))
  if (inliersOf(initial).length >= minPairs) consider(initial)
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const dt = points[j].t - points[i].t
      if (Math.abs(dt) < 2) continue
      const a = (points[j].p - points[i].p) / dt
      if (a < slopeMin || a > slopeMax) continue
      const line = { a, b: points[i].p - a * points[i].t }
      consider(line)
    }
  }
  if (best.count < minPairs) return initial
  const inliers = inliersOf(best.line)
  const refit = leastSquares(inliers.map((pt) => ({ t: pt.t, p: pt.p })))
  if (!refit) return initial
  if (refit.a < slopeMin || refit.a > slopeMax) return initial
  if (Math.abs(refit.a * midT + refit.b - midInitial) > reach) return initial
  return refit
}

/** True when the four corners keep a clockwise order and enclose an area. */
function convexQuad(quad: Quad): boolean {
  let sign: number | null = null
  let area2 = 0
  for (let i = 0; i < 4; i++) {
    const a = quad[i]
    const b = quad[(i + 1) % 4]
    const c = quad[(i + 2) % 4]
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
    if (Math.abs(cross) < 1e-6) return false
    const s = cross > 0 ? 1 : -1
    if (sign === null) sign = s
    else if (s !== sign) return false
    area2 += a.x * b.y - b.x * a.y
  }
  return Math.abs(area2) > 1
}
