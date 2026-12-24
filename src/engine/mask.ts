// Mask postprocess for the saliency detector: it outputs one probability per
// pixel, and the object is the largest connected region above a threshold.
//
// Integer math only: engine/mask.go mirrors this file function for function.

/** Bounding box of a connected region of a mask, in mask pixels. */
export interface MaskBox {
  x: number
  y: number
  w: number
  h: number
  /** Number of pixels in the region. */
  area: number
}

/**
 * Finds the bounding box of the largest connected region of a probability map
 * (values 0..255) above threshold, 8-connected. Returns null when nothing is
 * above the threshold.
 */
export function largestRegion(
  mask: ArrayLike<number>,
  width: number,
  height: number,
  threshold = 128,
): MaskBox | null {
  if (width < 1 || height < 1 || mask.length < width * height) return null
  const labels = new Uint8Array(width * height)
  const stack: number[] = []
  let best: MaskBox | null = null
  for (let start = 0; start < labels.length; start++) {
    if (labels[start] !== 0 || mask[start] < threshold) continue
    labels[start] = 1
    stack.length = 0
    stack.push(start)
    const sx = start % width
    const sy = Math.floor(start / width)
    let minX = sx
    let maxX = sx
    let minY = sy
    let maxY = sy
    let count = 0
    while (stack.length > 0) {
      const i = stack.pop() as number
      const x = i % width
      const y = Math.floor(i / width)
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
          if (labels[j] === 0 && mask[j] >= threshold) {
            labels[j] = 1
            stack.push(j)
          }
        }
      }
    }
    if (!best || count > best.area) {
      best = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, area: count }
    }
  }
  return best
}
