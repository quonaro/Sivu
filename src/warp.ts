// Perspective straightening for the crop step: the four corners picked by the
// user are warped into an upright rectangle, so an angled spine photo comes
// out flat and readable.

export interface Point {
  x: number
  y: number
}

/** Four corners, clockwise from the top-left of the straightened image. */
export type Quad = [Point, Point, Point, Point]

/** Longest side of the straightened image, in pixels. */
export const MAX_SIDE = 1600

const EPSILON = 1e-9

/**
 * Solves the homography (3x3, row-major, last entry 1) that maps from[i] onto
 * to[i]. Returns null when the points are degenerate (repeated or collinear).
 */
export function homography(from: Quad, to: Quad): number[] | null {
  // Unknowns a b c d e f g h:
  //   x' = (a x + b y + c) / (g x + h y + 1)
  //   y' = (d x + e y + f) / (g x + h y + 1)
  const m: number[][] = []
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i]
    const { x: u, y: v } = to[i]
    m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u])
    m.push([0, 0, 0, x, y, 1, -v * x, -v * y, v])
  }
  // Gauss-Jordan with partial pivoting.
  for (let col = 0; col < 8; col++) {
    let pivot = col
    for (let row = col + 1; row < 8; row++) {
      if (Math.abs(m[row][col]) > Math.abs(m[pivot][col])) pivot = row
    }
    if (Math.abs(m[pivot][col]) < EPSILON) return null
    if (pivot !== col) [m[pivot], m[col]] = [m[col], m[pivot]]
    for (let row = 0; row < 8; row++) {
      if (row === col) continue
      const factor = m[row][col] / m[col][col]
      if (factor === 0) continue
      for (let k = col; k <= 8; k++) m[row][k] -= factor * m[col][k]
    }
  }
  const h: number[] = []
  for (let i = 0; i < 8; i++) h.push(m[i][8] / m[i][i])
  h.push(1)
  return h
}

/** Applies a homography to a point. */
export function project(h: number[], p: Point): Point {
  const w = h[6] * p.x + h[7] * p.y + h[8]
  return {
    x: (h[0] * p.x + h[1] * p.y + h[2]) / w,
    y: (h[3] * p.x + h[4] * p.y + h[5]) / w,
  }
}

/** Axis-aligned rect around a quad, in the same share units. */
export function quadBounds(quad: Quad): { x: number; y: number; w: number; h: number } {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const p of quad) {
    if (p.x < x0) x0 = p.x
    if (p.y < y0) y0 = p.y
    if (p.x > x1) x1 = p.x
    if (p.y > y1) y1 = p.y
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/** Shoelace area of the quad, in the units of its points (0..1 for shares). */
export function quadArea(quad: Quad): number {
  let sum = 0
  for (let i = 0; i < 4; i++) {
    const a = quad[i]
    const b = quad[(i + 1) % 4]
    sum += a.x * b.y - b.x * a.y
  }
  return Math.abs(sum) / 2
}

/** True when the corners keep their order: no crossed edges, no flat corner. */
export function isConvexQuad(quad: Quad): boolean {
  let sign = 0
  for (let i = 0; i < 4; i++) {
    const a = quad[i]
    const b = quad[(i + 1) % 4]
    const c = quad[(i + 2) % 4]
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
    if (Math.abs(cross) < EPSILON) return false
    const s = cross > 0 ? 1 : -1
    if (sign === 0) sign = s
    else if (s !== sign) return false
  }
  return true
}

/**
 * Size of the straightened image: the average of the opposite sides of the
 * quad, whose corners are shares (0..1) of the photo, measured in the photo's
 * pixels and capped at MAX_SIDE. Callers with pixel corners must divide them
 * by the photo size first.
 */
export function quadSize(
  quad: Quad,
  imageWidth: number,
  imageHeight: number,
): { width: number; height: number } {
  const dist = (a: Point, b: Point) =>
    Math.hypot((a.x - b.x) * imageWidth, (a.y - b.y) * imageHeight)
  const width = (dist(quad[0], quad[1]) + dist(quad[3], quad[2])) / 2
  const height = (dist(quad[0], quad[3]) + dist(quad[1], quad[2])) / 2
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/**
 * Warps the quad of the source RGBA pixels into a dstWidth x dstHeight upright
 * image (bilinear sampling). A degenerate quad yields a transparent image.
 */
export function warpQuad(
  src: Uint8ClampedArray,
  srcWidth: number,
  srcHeight: number,
  quad: Quad,
  dstWidth: number,
  dstHeight: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(dstWidth * dstHeight * 4)
  const h = homography(
    [
      { x: 0, y: 0 },
      { x: dstWidth, y: 0 },
      { x: dstWidth, y: dstHeight },
      { x: 0, y: dstHeight },
    ],
    quad,
  )
  if (!h) return out
  for (let v = 0; v < dstHeight; v++) {
    for (let u = 0; u < dstWidth; u++) {
      const p = project(h, { x: u + 0.5, y: v + 0.5 })
      sampleBilinear(src, srcWidth, srcHeight, p.x, p.y, out, (v * dstWidth + u) * 4)
    }
  }
  return out
}

/** Samples src at continuous (x, y), where pixel centers sit at i + 0.5. */
function sampleBilinear(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  out: Uint8ClampedArray,
  offset: number,
): void {
  const fx = x - 0.5
  const fy = y - 0.5
  const x0 = Math.floor(fx)
  const y0 = Math.floor(fy)
  const tx = fx - x0
  const ty = fy - y0
  const clampX = (v: number) => Math.min(width - 1, Math.max(0, v))
  const clampY = (v: number) => Math.min(height - 1, Math.max(0, v))
  const ax = clampX(x0)
  const bx = clampX(x0 + 1)
  const ay = clampY(y0)
  const by = clampY(y0 + 1)
  for (let c = 0; c < 4; c++) {
    const p00 = src[(ay * width + ax) * 4 + c]
    const p10 = src[(ay * width + bx) * 4 + c]
    const p01 = src[(by * width + ax) * 4 + c]
    const p11 = src[(by * width + bx) * 4 + c]
    const top = p00 + (p10 - p00) * tx
    const bottom = p01 + (p11 - p01) * tx
    out[offset + c] = top + (bottom - top) * ty
  }
}

/**
 * Eased progress for the crop animation: 0..1 in, 0..1 out, ease-out cubic.
 * Plain arithmetic so the same values pin both the Go and JS sides.
 */
export function easeOut(t: number): number {
  const k = Math.min(1, Math.max(0, t))
  return 1 - (1 - k) ** 3
}

/** Interpolates every corner of from towards to by eased progress t (0..1). */
export function lerpQuad(from: Quad, to: Quad, t: number): Quad {
  const k = easeOut(t)
  return from.map((p, i) => ({
    x: p.x + (to[i].x - p.x) * k,
    y: p.y + (to[i].y - p.y) * k,
  })) as Quad
}

export interface DetectedRegion {
  x: number
  y: number
  w: number
  h: number
  quad?: Point[]
}

/** Converts a detected region into a crop quad, keeping tilted corners when they are valid. */
export function regionToQuad(region: DetectedRegion, width: number, height: number): Quad {
  if (region.quad && region.quad.length === 4) {
    const quad = region.quad.map((p) => ({ x: p.x / width, y: p.y / height })) as Quad
    if (isConvexQuad(quad)) return quad
  }
  const x0 = region.x / width
  const y0 = region.y / height
  const x1 = (region.x + region.w) / width
  const y1 = (region.y + region.h) / height
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ]
}
