// Pure-JS mirror of engine/textbox.go. Keep both sides in lockstep: the
// fixtures in the tests are the contract.
//
// The ONNX text detector outputs one probability per pixel; everything after
// that is integer logic: binarize, find connected regions, score them and grow
// each tight glyph mask to the full stroke width.

/** A candidate text region in map pixels, with the mean probability 0..255. */
export interface Box {
  x: number
  y: number
  w: number
  h: number
  score: number
}

/** Probability above which a pixel counts as text (0.3 in 0..255 units). */
const TEXT_THRESH = 77
/** Lowest mean probability worth returning (0.6). */
const BOX_THRESH = 153
/** Specks smaller than this are noise, not text. */
const MIN_PIXELS = 9
/** Padding is area * UNCLIP_NUM / (UNCLIP_DEN * perimeter) = 1.5 * area / perimeter. */
const UNCLIP_NUM = 3
const UNCLIP_DEN = 4

/**
 * Finds the connected text regions of a probability map. prob holds
 * width*height values 0..255, row-major; boxes are in map pixels, grown by the
 * unclip ratio, sorted by score (best first, then top to bottom, left to right)
 * and dropped when they are too faint or too small.
 */
export function textBoxes(prob: ArrayLike<number>, width: number, height: number): Box[] {
  if (width < 1 || height < 1 || prob.length < width * height) return []
  const labels = new Int32Array(width * height)
  const stack: number[] = []
  const boxes: Box[] = []
  let label = 0
  for (let start = 0; start < labels.length; start++) {
    if (labels[start] !== 0 || prob[start] < TEXT_THRESH) continue
    label++
    labels[start] = label
    stack.length = 0
    stack.push(start)
    let minX = start % width
    let minY = Math.floor(start / width)
    let maxX = minX
    let maxY = minY
    let sum = 0
    let count = 0
    while (stack.length > 0) {
      const i = stack.pop() as number
      const x = i % width
      const y = Math.floor(i / width)
      sum += prob[i]
      count++
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const j = ny * width + nx
          if (labels[j] === 0 && prob[j] >= TEXT_THRESH) {
            labels[j] = label
            stack.push(j)
          }
        }
      }
    }
    if (count < MIN_PIXELS || sum < count * BOX_THRESH) continue
    const w = maxX - minX + 1
    const h = maxY - minY + 1
    const pad = Math.floor((count * UNCLIP_NUM) / (UNCLIP_DEN * (w + h)))
    const x0 = Math.max(0, minX - pad)
    const y0 = Math.max(0, minY - pad)
    const x1 = Math.min(width - 1, maxX + pad)
    const y1 = Math.min(height - 1, maxY + pad)
    boxes.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, score: Math.floor(sum / count) })
  }
  return boxes.sort(boxCompare)
}

/** Score first (best first), then top to bottom and left to right. */
function boxCompare(a: Box, b: Box): number {
  if (a.score !== b.score) return b.score - a.score
  if (a.y !== b.y) return a.y - b.y
  return a.x - b.x
}
