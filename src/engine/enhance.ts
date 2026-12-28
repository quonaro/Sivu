// Safe photo normalization for scanned covers and spines.
//
// The previous version tried to subtract a global "white glare" baseline from
// minimum-channel medians; on real multi-colour covers that destroyed dark
// artwork and saturated bands. This version is deliberately conservative:
// it only adjusts luminance contrast around the median (within tight limits),
// adds a small saturation lift and a mild luminance unsharp mask, keeping hue
// and surface colour ratios intact. Heavy restoration (specular glare, fading,
// uneven light) is handled by the learned ONNX model (src/restore.ts); this
// pass is the always-available offline fallback and runs before it.
//
// Integer math only: engine/enhance.go mirrors this file and both sides are
// pinned by the same fixture.

/** Percentile of the luma histogram used as the dark/light ends, in percent. */
const LOW_PERCENT = 2
const HIGH_PERCENT = 98
/** Contrast expansion limits, fixed point 256: 1.0x..1.25x around midtone. */
const SCALE_MIN = 256
const SCALE_MAX = 320
/** Target tonal span used to pick the contrast scale. */
const TARGET_RANGE = 224
/** Saturation lift around luma, in percent (110 = +10%). */
const SATURATION_NUM = 110
const SATURATION_DEN = 100
/** Unsharp mask amount and ceiling applied to luminance, in percent / levels. */
const SHARPEN_NUM = 30
const SHARPEN_DEN = 100
const DETAIL_LIMIT = 10

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

function luma(r: number, g: number, b: number): number {
  return Math.trunc((r * 77 + g * 150 + b * 29) / 256)
}

/** Value at `percent` of `count` samples over a 256-bin histogram. */
function percentile(hist: Int32Array, count: number, percent: number): number {
  const target = Math.trunc((count * percent) / 100)
  let sum = 0
  for (let v = 0; v < 256; v++) {
    sum += hist[v]
    if (sum > target) return v
  }
  return 255
}

/**
 * Returns a gently normalized copy of RGBA pixels: same size and alpha.
 * Short or invalid buffers yield an empty array.
 */
export function enhanceImage(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
): Uint8ClampedArray {
  if (width < 1 || height < 1 || rgba.length < width * height * 4) {
    return new Uint8ClampedArray(0)
  }
  const n = width * height
  const hist = new Int32Array(256)
  const lumas0 = new Uint8Array(n)
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const y = luma(rgba[j], rgba[j + 1], rgba[j + 2])
    lumas0[i] = y
    hist[y]++
  }
  const lo = percentile(hist, n, LOW_PERCENT)
  const hi = percentile(hist, n, HIGH_PERCENT)
  const midtone = Math.trunc((lo + hi) / 2)
  const spread = Math.max(1, hi - lo)
  // Never compress an already contrasty image; expand low-contrast ones around
  // the midtone so overall brightness stays put.
  const scale = clamp(Math.trunc((TARGET_RANGE * 256) / spread), SCALE_MIN, SCALE_MAX)

  // Contrast around the midtone, saturation lift, then store the new luma.
  const flat = new Int32Array(n * 3)
  const lumas = new Int32Array(n)
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const y0 = lumas0[i]
    const yc = clampByte(midtone + Math.trunc(((y0 - midtone) * scale) / 256))
    const r0 = rgba[j]
    const g0 = rgba[j + 1]
    const b0 = rgba[j + 2]
    let r = y0 > 0 ? Math.trunc((r0 * yc) / y0) : yc
    let g = y0 > 0 ? Math.trunc((g0 * yc) / y0) : yc
    let b = y0 > 0 ? Math.trunc((b0 * yc) / y0) : yc
    r = clampByte(r)
    g = clampByte(g)
    b = clampByte(b)
    const y1 = luma(r, g, b)
    r = clampByte(r + Math.trunc(((r - y1) * (SATURATION_NUM - SATURATION_DEN)) / SATURATION_DEN))
    g = clampByte(g + Math.trunc(((g - y1) * (SATURATION_NUM - SATURATION_DEN)) / SATURATION_DEN))
    b = clampByte(b + Math.trunc(((b - y1) * (SATURATION_NUM - SATURATION_DEN)) / SATURATION_DEN))
    flat[i * 3] = r
    flat[i * 3 + 1] = g
    flat[i * 3 + 2] = b
    lumas[i] = luma(r, g, b)
  }

  // Separable 5-tap binomial blur of luminance, edges clamped.
  const tmp = new Int32Array(n)
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      const xm2 = x >= 2 ? x - 2 : 0
      const xm1 = x >= 1 ? x - 1 : 0
      const xp1 = x + 1 < width ? x + 1 : width - 1
      const xp2 = x + 2 < width ? x + 2 : width - 1
      tmp[row + x] =
        (lumas[row + xm2] +
          4 * lumas[row + xm1] +
          6 * lumas[row + x] +
          4 * lumas[row + xp1] +
          lumas[row + xp2] +
          8) >>
        4
    }
  }
  const blur = new Int32Array(n)
  for (let y = 0; y < height; y++) {
    const ym2 = (y >= 2 ? y - 2 : 0) * width
    const ym1 = (y >= 1 ? y - 1 : 0) * width
    const yp1 = (y + 1 < height ? y + 1 : height - 1) * width
    const yp2 = (y + 2 < height ? y + 2 : height - 1) * width
    const y0 = y * width
    for (let x = 0; x < width; x++) {
      blur[y0 + x] =
        (tmp[ym2 + x] + 4 * tmp[ym1 + x] + 6 * tmp[y0 + x] + 4 * tmp[yp1 + x] + tmp[yp2 + x] + 8) >>
        4
    }
  }

  const out = new Uint8ClampedArray(n * 4)
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const detail = clamp(
      Math.trunc(((lumas[i] - blur[i]) * SHARPEN_NUM) / SHARPEN_DEN),
      -DETAIL_LIMIT,
      DETAIL_LIMIT,
    )
    out[j] = clampByte(flat[i * 3] + detail)
    out[j + 1] = clampByte(flat[i * 3 + 1] + detail)
    out[j + 2] = clampByte(flat[i * 3 + 2] + detail)
    out[j + 3] = rgba[j + 3]
  }
  return out
}
