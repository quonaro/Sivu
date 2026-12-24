// RTMDet-R postprocess for Sivu's Apache-2.0 book detector. The exported ONNX
// graph returns raw per-anchor values (no NMS) so the same pure decoder can be
// unit tested without ONNX runtime:
//
//   [cls_logit, d_left, d_top, d_right, d_bottom, angle_rad]
//
// Anchors are laid out in feature-map order for 640 px letterboxed input:
// 80x80 stride 8, 40x40 stride 16, 20x20 stride 32. The decoder applies the
// sigmoid, converts distances + angle to a rotated box, regularises the angle
// to [-pi/2, pi/2) (MMRotate le90) and suppresses overlaps with polygon NMS.

import { obbQuad, polygonIou, type ObbDetection, type ObbOptions } from './obb'

/** Default input side the Sivu RTMDet-R model was trained/exported for. */
export const RTMDET_INPUT_SIZE = 640

/** Feature strides in the order the head emits them (P3 -> P5). */
const RTMDET_STRIDES = [8, 16, 32] as const

const SIGMOID_MIN = -80
const SIGMOID_MAX = 80

function sigmoid(value: number): number {
  if (value < SIGMOID_MIN) return 0
  if (value > SIGMOID_MAX) return 1
  return 1 / (1 + Math.exp(-value))
}

/** Regularises an angle into MMRotate's le90 range [-pi/2, pi/2). */
function normLe90(angle: number): number {
  const pi = Math.PI
  return ((((angle + pi / 2) % pi) + pi) % pi) - pi / 2
}

export interface RtmdetOptions extends ObbOptions {
  /** Model input side length in pixels (default 640). */
  inputSize?: number
}

/**
 * Decodes a raw RTMDet-R output tensor into oriented boxes. Accepts either
 * `[1, anchors, 6]` or `[1, 6, anchors]`. Returns boxes sorted by descending
 * confidence after polygon NMS.
 */
export function decodeRtmdet(
  output: ArrayLike<number>,
  dims: readonly number[],
  options: RtmdetOptions = {},
): ObbDetection[] {
  const confThreshold = options.confThreshold ?? 0.25
  const iouThreshold = options.iouThreshold ?? 0.45
  const maxDetections = options.maxDetections ?? 10
  const bounds = options.bounds
  const inputSize = options.inputSize ?? RTMDET_INPUT_SIZE
  const outOfBoundsPenalty = 0.75

  if (dims.length !== 3) return []
  const d1 = dims[1]
  const d2 = dims[2]
  if (d1 < 1 || d2 < 1) return []
  if (output.length < d1 * d2) return []
  // One axis is 6 channels (score + 4 distances + angle).
  const anchorsFirst = d2 === 6 && d1 !== 6
  const channelsFirst = d1 === 6
  if (!anchorsFirst && !channelsFirst) return []
  if (anchorsFirst && d1 === 0) return []
  const anchors = anchorsFirst ? d1 : d2
  const at = (anchor: number, channel: number) =>
    anchorsFirst ? output[anchor * 6 + channel] : output[channel * anchors + anchor]

  // Expected anchor count for the configured square input.
  let expected = 0
  for (const stride of RTMDET_STRIDES) {
    const size = Math.ceil(inputSize / stride)
    expected += size * size
  }
  if (anchors !== expected) return []

  const boxes: (ObbDetection & { rank: number })[] = []
  let anchor = 0
  for (const stride of RTMDET_STRIDES) {
    const size = Math.ceil(inputSize / stride)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++, anchor++) {
        const logit = at(anchor, 0)
        const confidence = sigmoid(logit)
        if (!(confidence >= confThreshold)) continue
        const d0 = at(anchor, 1)
        const d1v = at(anchor, 2)
        const d2v = at(anchor, 3)
        const d3 = at(anchor, 4)
        const angleRaw = at(anchor, 5)
        if (![d0, d1v, d2v, d3, angleRaw].every(Number.isFinite)) continue
        const w = d0 + d2v
        const h = d1v + d3
        if (!(w > 0) || !(h > 0)) continue
        const px = x * stride
        const py = y * stride
        const ox = (d2v - d0) / 2
        const oy = (d3 - d1v) / 2
        const cos = Math.cos(angleRaw)
        const sin = Math.sin(angleRaw)
        const cx = px + cos * ox - sin * oy
        const cy = py + sin * ox + cos * oy
        const angle = normLe90(angleRaw)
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
        boxes.push({ quad, confidence, classIndex: 0, rank })
      }
    }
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
