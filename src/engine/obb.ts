// YOLO OBB postprocess: decodes the raw ONNX output (one row per anchor with
// [cx, cy, w, h, ...class scores, angle]) into oriented boxes and suppresses
// overlapping detections with greedy polygon NMS.
//
// Pure math on plain arrays: no DOM or ONNX runtime here, so the model can be
// swapped or tested without a browser.

import type { Point, Quad } from '../warp'

/** One decoded oriented bounding box with its class confidence. */
export interface ObbDetection {
  /** Corners in model input pixels, clockwise from the top-left-most corner. */
  quad: Quad
  confidence: number
  classIndex: number
}

export interface ObbOptions {
  /** Minimum class confidence kept. */
  confThreshold?: number
  /** Polygon IoU above which a lower-scoring box is suppressed. */
  iouThreshold?: number
  /** Upper bound on kept boxes. */
  maxDetections?: number
  /** Valid image rectangle in model pixels; boxes leaving it are scored down. */
  bounds?: { x: number; y: number; width: number; height: number }
}

/** Converts YOLO's [cx, cy, w, h, angle] into four corners, clockwise from the top-left-most. */
export function obbQuad(cx: number, cy: number, w: number, h: number, angle: number): Quad {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const hw = w / 2
  const hh = h / 2
  // Ultralytics xywhr2xyxyxyxy: right = center + w/2 * (cos, sin),
  // vec = h/2 * (-sin, cos), corners: right+vec, right-vec, left-vec, left+vec.
  const rx = cx + hw * cos
  const ry = cy + hw * sin
  const lx = cx - hw * cos
  const ly = cy - hw * sin
  const vx = -hh * sin
  const vy = hh * cos
  // Ultralytics corners run counter-clockwise in screen coordinates; reverse
  // them so the quad is clockwise like the rest of the crop geometry.
  const corners: Quad = [
    { x: lx + vx, y: ly + vy },
    { x: lx - vx, y: ly - vy },
    { x: rx - vx, y: ry - vy },
    { x: rx + vx, y: ry + vy },
  ]
  return startTopLeft(corners)
}

/** Rotates a clockwise quad so the corner with the smallest x+y comes first. */
function startTopLeft(quad: Quad): Quad {
  let best = 0
  let bestSum = Number.POSITIVE_INFINITY
  for (let i = 0; i < 4; i++) {
    const sum = quad[i].x + quad[i].y
    if (sum < bestSum) {
      bestSum = sum
      best = i
    }
  }
  if (best === 0) return quad
  return [quad[best], quad[(best + 1) % 4], quad[(best + 2) % 4], quad[(best + 3) % 4]]
}

/**
 * Decodes a raw OBB model output. Accepts either [1, channels, anchors] (the
 * ultralytics export layout) or [1, anchors, channels], with
 * channels = 4 box values + class scores + 1 angle. Returns boxes sorted by
 * descending confidence after polygon NMS.
 */
export function decodeObb(
  output: ArrayLike<number>,
  dims: readonly number[],
  options: ObbOptions = {},
): ObbDetection[] {
  const confThreshold = options.confThreshold ?? 0.25
  const iouThreshold = options.iouThreshold ?? 0.45
  const maxDetections = options.maxDetections ?? 20
  const bounds = options.bounds
  // A box crossing the photo edge is either a cropped object or a sloppy
  // neighbour anchor; keep it but let a slightly weaker contained box win.
  const outOfBoundsPenalty = 0.75
  if (dims.length !== 3) return []
  const d1 = dims[1]
  const d2 = dims[2]
  if (d1 < 1 || d2 < 1 || output.length < d1 * d2) return []
  // Channels = 4 box values + nc class scores + 1 angle, so a valid layout
  // needs at least 6 values on that axis. When both axes qualify (small test
  // outputs), the shorter one is the channels axis.
  const channelsFirst = d1 >= 6
  const anchorsFirst = d2 >= 6
  if (!channelsFirst && !anchorsFirst) return []
  const transposed = !channelsFirst ? true : !anchorsFirst ? false : d2 < d1
  const channels = transposed ? d2 : d1
  const anchors = transposed ? d1 : d2
  if (channels < 6) return []
  const classes = channels - 5
  const at = (anchor: number, channel: number) =>
    transposed ? output[anchor * channels + channel] : output[channel * anchors + anchor]

  const boxes: (ObbDetection & { rank: number })[] = []
  for (let a = 0; a < anchors; a++) {
    let classIndex = 0
    let confidence = at(a, 4)
    for (let c = 1; c < classes; c++) {
      const score = at(a, 4 + c)
      if (score > confidence) {
        confidence = score
        classIndex = c
      }
    }
    if (!(confidence >= confThreshold)) continue
    const cx = at(a, 0)
    const cy = at(a, 1)
    const w = at(a, 2)
    const h = at(a, 3)
    const angle = at(a, 4 + classes)
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) continue
    if (!(w > 0) || !(h > 0) || !Number.isFinite(angle)) continue
    const quad = obbQuad(cx, cy, w, h, angle)
    let rank = confidence
    if (
      bounds &&
      quad.some(
        (p) =>
          p.x < bounds.x - 0.5 ||
          p.y < bounds.y - 0.5 ||
          p.x > bounds.x + bounds.width + 0.5 ||
          p.y > bounds.y + bounds.height + 0.5,
      )
    ) {
      rank *= outOfBoundsPenalty
    }
    boxes.push({ quad, confidence, classIndex, rank })
  }
  boxes.sort((a, b) => b.rank - a.rank)
  const kept: ObbDetection[] = []
  for (const candidate of boxes) {
    let suppressed = false
    for (const existing of kept) {
      if (polygonIou(candidate.quad, existing.quad) > iouThreshold) {
        suppressed = true
        break
      }
    }
    if (suppressed) continue
    kept.push({
      quad: candidate.quad,
      confidence: candidate.confidence,
      classIndex: candidate.classIndex,
    })
    if (kept.length >= maxDetections) break
  }
  return kept
}

/** Signed area of a polygon (positive when clockwise in screen coordinates). */
export function polygonArea(polygon: readonly Point[]): number {
  let sum = 0
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]
    const b = polygon[(i + 1) % polygon.length]
    sum += a.x * b.y - b.x * a.y
  }
  return Math.abs(sum) / 2
}

/** Clips a convex polygon against the half-plane left of a → b. */
function clipHalfPlane(polygon: Point[], a: Point, b: Point): Point[] {
  const out: Point[] = []
  const side = (p: Point) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
  for (let i = 0; i < polygon.length; i++) {
    const cur = polygon[i]
    const next = polygon[(i + 1) % polygon.length]
    const sc = side(cur)
    const sn = side(next)
    if (sc >= 0) out.push(cur)
    if ((sc >= 0 && sn < 0) || (sc < 0 && sn >= 0)) {
      const t = sc / (sc - sn)
      out.push({ x: cur.x + (next.x - cur.x) * t, y: cur.y + (next.y - cur.y) * t })
    }
  }
  return out
}

/** Ensures a polygon is ordered clockwise in screen coordinates. */
function clockwise(polygon: readonly Point[]): Point[] {
  let signed = 0
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]
    const b = polygon[(i + 1) % polygon.length]
    signed += a.x * b.y - b.x * a.y
  }
  // In screen coordinates (y down) clockwise gives positive shoelace terms.
  return signed >= 0 ? [...polygon] : [...polygon].reverse()
}

/** Intersection polygon area of two convex polygons (Sutherland–Hodgman). */
export function polygonIntersectionArea(a: readonly Point[], b: readonly Point[]): number {
  const clip = clockwise(b)
  let subject = clockwise(a)
  for (let i = 0; i < clip.length && subject.length > 0; i++) {
    subject = clipHalfPlane(subject, clip[i], clip[(i + 1) % clip.length])
  }
  return subject.length >= 3 ? polygonArea(subject) : 0
}

/** Intersection over union of two convex polygons. */
export function polygonIou(a: readonly Point[], b: readonly Point[]): number {
  const areaA = polygonArea(a)
  const areaB = polygonArea(b)
  if (!(areaA > 0) || !(areaB > 0)) return 0
  const overlap = polygonIntersectionArea(a, b)
  const union = areaA + areaB - overlap
  return union > 0 ? overlap / union : 0
}
