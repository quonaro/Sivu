// Photo normalization for scanned spines: removes flash/glare hotspots,
// flattens uneven lighting and boosts print-like contrast while keeping the
// surface color and printed text intact.
//
// How it works:
// 1. Split the photo into a coarse grid of cells and take each channel's
//    median. Thin text strokes disappear in the median, leaving the smooth
//    surface color + flash glare field.
// 2. Estimate the additive white specular component from the smoothed minimum
//    channel above its baseline and subtract it from the cell color. Clipped
//    cells borrow the diffuse chroma of the nearest non-glare cell.
// 3. Normalize the surface brightness per cell, then reconstruct every pixel
//    as corrected smooth background + high-frequency detail from the original.
// 4. Apply contrast around the median and a mild saturation boost.
//
// Integer math only: engine/enhance.go mirrors this file function for function,
// and both sides are pinned by the same fixture.

const CELLS_PER_SHORT_SIDE = 4
/** Cell brightness after illumination flattening, 0..255. */
const TARGET_BACKGROUND = 165
/** Percentile of the smooth minimum channel taken as the diffuse baseline. */
const BASELINE_PERCENT = 10
/** Smallest specular excess worth fixing. */
const GLARE_MIN = 10
const GAIN_MIN = 90
const GAIN_MAX = 768
const CONTRAST_NUM = 13
const CONTRAST_DEN = 10
const TARGET_MEDIAN = 160
const SATURATION_NUM = 11
const SATURATION_DEN = 10
/** Background above this is treated as clipped highlight for detail recovery. */
const CLIPPED_BACKGROUND = 200

interface Grid {
  nx: number
  ny: number
  cs: number
  r: Int32Array
  g: Int32Array
  b: Int32Array
}

function luma(r: number, g: number, b: number): number {
  return Math.trunc((r * 77 + g * 150 + b * 29) / 256)
}

function clampByte(v: number): number {
  return Math.min(255, Math.max(0, v))
}

function cellMedian(hist: Int32Array, count: number): number {
  let sum = 0
  for (let v = 0; v < 256; v++) {
    sum += hist[v]
    if (sum * 2 > count) return v
  }
  return 255
}

/** Median RGB of every cell over a 256-bin histogram: O(pixels), no sorting. */
function buildCells(rgba: ArrayLike<number>, width: number, height: number, cs: number): Grid {
  const nx = Math.ceil(width / cs)
  const ny = Math.ceil(height / cs)
  const count = nx * ny
  const hists = new Int32Array(count * 3 * 256)
  const sizes = new Int32Array(count)
  for (let y = 0; y < height; y++) {
    const gy = Math.trunc(y / cs)
    for (let x = 0; x < width; x++) {
      const gx = Math.trunc(x / cs)
      const cell = gy * nx + gx
      sizes[cell]++
      const i = (y * width + x) * 4
      hists[cell * 768 + rgba[i]]++
      hists[cell * 768 + 256 + rgba[i + 1]]++
      hists[cell * 768 + 512 + rgba[i + 2]]++
    }
  }
  const grid: Grid = {
    nx,
    ny,
    cs,
    r: new Int32Array(count),
    g: new Int32Array(count),
    b: new Int32Array(count),
  }
  for (let cell = 0; cell < count; cell++) {
    const base = cell * 768
    grid.r[cell] = cellMedian(hists.subarray(base, base + 256), sizes[cell])
    grid.g[cell] = cellMedian(hists.subarray(base + 256, base + 512), sizes[cell])
    grid.b[cell] = cellMedian(hists.subarray(base + 512, base + 768), sizes[cell])
  }
  return grid
}

function cellAt(grid: Grid, cell: number, c: number): number {
  return c === 0 ? grid.r[cell] : c === 1 ? grid.g[cell] : grid.b[cell]
}

function sampleGrid(grid: Grid, x: number, y: number, out: Int32Array): void {
  const { nx, ny, cs } = grid
  let qx = Math.trunc(((2 * x + 1 - cs) * 256) / (2 * cs))
  if (qx < 0) qx = 0
  const maxX = (nx - 1) * 256
  if (qx > maxX) qx = maxX
  const x0 = qx >> 8
  const tx = qx - (x0 << 8)
  const x1 = x0 + 1 < nx ? x0 + 1 : x0
  let qy = Math.trunc(((2 * y + 1 - cs) * 256) / (2 * cs))
  if (qy < 0) qy = 0
  const maxY = (ny - 1) * 256
  if (qy > maxY) qy = maxY
  const y0 = qy >> 8
  const ty = qy - (y0 << 8)
  const y1 = y0 + 1 < ny ? y0 + 1 : y0
  const i00 = y0 * nx + x0
  const i10 = y0 * nx + x1
  const i01 = y1 * nx + x0
  const i11 = y1 * nx + x1
  for (let c = 0; c < 3; c++) {
    const a = cellAt(grid, i00, c)
    const b = cellAt(grid, i10, c)
    const d = cellAt(grid, i01, c)
    const e = cellAt(grid, i11, c)
    const top = a * (256 - tx) + b * tx
    const bottom = d * (256 - tx) + e * tx
    out[c] = (top * (256 - ty) + bottom * ty + 32768) >> 16
  }
}

/** Builds the glare-free, brightness-normalized background grid. */
function normalizedBackground(bg: Grid): Grid {
  const count = bg.nx * bg.ny
  const mins = new Int32Array(count)
  for (let cell = 0; cell < count; cell++) {
    mins[cell] = Math.min(bg.r[cell], bg.g[cell], bg.b[cell])
  }
  const sorted = Int32Array.from(mins).sort()
  const baseline = sorted[Math.trunc(count / BASELINE_PERCENT)]
  const excess = new Int32Array(count)
  for (let cell = 0; cell < count; cell++) {
    excess[cell] = Math.max(0, mins[cell] - baseline)
  }
  const corrected = new Int32Array(count * 3)
  for (let cell = 0; cell < count; cell++) {
    const r = bg.r[cell]
    const g = bg.g[cell]
    const b = bg.b[cell]
    const e = excess[cell]
    let dr = Math.max(0, r - e)
    let dg = Math.max(0, g - e)
    let db = Math.max(0, b - e)
    if (e > GLARE_MIN) {
      const mx0 = Math.max(r, g, b)
      const mx = Math.max(dr, dg, db)
      const mn = Math.min(dr, dg, db)
      const lowSat = mx > 0 && (mx - mn) * 100 < mx * 35
      if (mx0 >= 250 || lowSat) {
        const gx = cell % bg.nx
        const gy = Math.trunc(cell / bg.nx)
        let best = -1
        let accR = 0
        let accG = 0
        let accB = 0
        let matches = 0
        for (let other = 0; other < count; other++) {
          if (excess[other] > GLARE_MIN) continue
          const ox = other % bg.nx
          const oy = Math.trunc(other / bg.nx)
          const dist = Math.abs(ox - gx) * 2 + Math.abs(oy - gy)
          const sr = bg.r[other]
          const sg = bg.g[other]
          const sb = bg.b[other]
          const sum = sr + sg + sb
          if (sum <= 10) continue
          if (best < 0 || dist < best) {
            best = dist
            accR = 0
            accG = 0
            accB = 0
            matches = 0
          }
          if (dist === best) {
            accR += Math.trunc((sr * 256) / sum)
            accG += Math.trunc((sg * 256) / sum)
            accB += Math.trunc((sb * 256) / sum)
            matches++
          }
        }
        if (matches > 0) {
          const chR = Math.trunc(accR / matches)
          const chG = Math.trunc(accG / matches)
          const chB = Math.trunc(accB / matches)
          const lum = luma(dr, dg, db)
          const chromaLuma = Math.trunc((chR * 77 + chG * 150 + chB * 29) / 256)
          if (chromaLuma > 5) {
            dr = Math.trunc((lum * chR) / chromaLuma)
            dg = Math.trunc((lum * chG) / chromaLuma)
            db = Math.trunc((lum * chB) / chromaLuma)
          }
        }
      }
    }
    corrected[cell * 3] = dr
    corrected[cell * 3 + 1] = dg
    corrected[cell * 3 + 2] = db
  }
  const out: Grid = {
    nx: bg.nx,
    ny: bg.ny,
    cs: bg.cs,
    r: new Int32Array(count),
    g: new Int32Array(count),
    b: new Int32Array(count),
  }
  for (let cell = 0; cell < count; cell++) {
    const r = corrected[cell * 3]
    const g = corrected[cell * 3 + 1]
    const b = corrected[cell * 3 + 2]
    const y = Math.max(1, luma(r, g, b))
    let gain = Math.trunc((TARGET_BACKGROUND * 256) / y)
    if (gain < GAIN_MIN) gain = GAIN_MIN
    else if (gain > GAIN_MAX) gain = GAIN_MAX
    out.r[cell] = Math.trunc((r * gain) / 256)
    out.g[cell] = Math.trunc((g * gain) / 256)
    out.b[cell] = Math.trunc((b * gain) / 256)
  }
  return out
}

/**
 * Returns a glare-free, evenly lit, high-contrast copy of RGBA pixels: same
 * size and alpha. Short or invalid buffers yield an empty array.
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
  const cs = Math.max(4, Math.trunc((Math.min(width, height) + 2) / CELLS_PER_SHORT_SIDE))
  const bg = buildCells(rgba, width, height, cs)
  const norm = normalizedBackground(bg)
  const bgSample = new Int32Array(3)
  const normSample = new Int32Array(3)
  const flat = new Int32Array(n * 3)
  const lumas = new Uint8Array(n)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const j = i * 4
      sampleGrid(bg, x, y, bgSample)
      sampleGrid(norm, x, y, normSample)
      const r = rgba[j]
      const g = rgba[j + 1]
      const b = rgba[j + 2]
      const bgMin = Math.min(bgSample[0], bgSample[1], bgSample[2])
      const bgMax = Math.max(bgSample[0], bgSample[1], bgSample[2])
      let outR: number
      let outG: number
      let outB: number
      if (bgMax >= 250 || bgMin >= CLIPPED_BACKGROUND) {
        // Clipped highlight: per-channel deltas only carry blue/brightness
        // leftovers; recover white text with a neutral min-channel detail.
        const detail = Math.min(r, g, b) - bgMin
        outR = clampByte(normSample[0] + detail)
        outG = clampByte(normSample[1] + detail)
        outB = clampByte(normSample[2] + detail)
      } else {
        outR = clampByte(normSample[0] + r - bgSample[0])
        outG = clampByte(normSample[1] + g - bgSample[1])
        outB = clampByte(normSample[2] + b - bgSample[2])
      }
      flat[i * 3] = outR
      flat[i * 3 + 1] = outG
      flat[i * 3 + 2] = outB
      lumas[i] = luma(outR, outG, outB)
    }
  }
  const mid = Uint8Array.from(lumas).sort()[Math.trunc(n / 2)]
  const out = new Uint8ClampedArray(n * 4)
  for (let i = 0; i < n; i++) {
    const r = flat[i * 3]
    const g = flat[i * 3 + 1]
    const b = flat[i * 3 + 2]
    const y = lumas[i]
    const ny = Math.trunc(((y - mid) * CONTRAST_NUM) / CONTRAST_DEN) + TARGET_MEDIAN
    let r2 = 0
    let g2 = 0
    let b2 = 0
    if (y > 0) {
      r2 = Math.trunc((r * ny) / y)
      g2 = Math.trunc((g * ny) / y)
      b2 = Math.trunc((b * ny) / y)
    }
    const y2 = luma(r2, g2, b2)
    const saturatedR = Math.trunc(
      (r2 * SATURATION_DEN + (r2 - y2) * (SATURATION_NUM - SATURATION_DEN)) / SATURATION_DEN,
    )
    const saturatedG = Math.trunc(
      (g2 * SATURATION_DEN + (g2 - y2) * (SATURATION_NUM - SATURATION_DEN)) / SATURATION_DEN,
    )
    const saturatedB = Math.trunc(
      (b2 * SATURATION_DEN + (b2 - y2) * (SATURATION_NUM - SATURATION_DEN)) / SATURATION_DEN,
    )
    out[i * 4] = clampByte(saturatedR)
    out[i * 4 + 1] = clampByte(saturatedG)
    out[i * 4 + 2] = clampByte(saturatedB)
    out[i * 4 + 3] = rgba[i * 4 + 3]
  }
  return out
}
