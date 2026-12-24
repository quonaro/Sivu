// Picking the book out of the detector's text regions. Pure logic, covered by
// src/engine/spine.test.ts.

import type { Point } from '../warp'

/** A text region in source pixels, with its mean probability 0..255. */
export interface Region {
  x: number
  y: number
  w: number
  h: number
  score: number
  /** Corners of the refined crop in source pixels, clockwise from top left. */
  quad?: [Point, Point, Point, Point]
}

/**
 * Grows a detected text region to the physical edges of the object it sits
 * on: the detector only sees glyphs, but a spine has strong edges a few pixels
 * outside them. Works on RGBA at the detector's resolution and uses chroma as
 * well as luma, so a finger next to an orange spine is still a boundary.
 */
export function refineEdges(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  seed: Region,
): Region {
  if (seed.w < 2 || seed.h < 4 || rgba.length < width * height * 4) return seed
  const y0 = Math.max(0, seed.y + Math.floor(seed.h / 10))
  const y1 = Math.min(height, seed.y + seed.h - Math.floor(seed.h / 10))
  const xLo = Math.max(1, seed.x - seed.w * 2)
  const xHi = Math.min(width - 2, seed.x + seed.w * 3)
  if (y1 <= y0 || xHi <= xLo) return seed
  const mag = new Int32Array(width)
  const sumY = new Int32Array(width)
  const sumR = new Int32Array(width)
  const sumB = new Int32Array(width)
  const luma = (i: number) =>
    Math.floor((rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114) / 1000)
  for (let y = y0; y < y1; y++) {
    const row = y * width
    for (let x = xLo; x <= xHi; x++) {
      const j = (row + x) * 4
      const dy = luma(j + 4) - luma(j - 4)
      const dr = rgba[j + 4] - rgba[j + 5] - (rgba[j - 4] - rgba[j - 3])
      const db =
        2 * rgba[j + 6] - rgba[j + 4] - rgba[j + 5] - (2 * rgba[j - 2] - rgba[j - 4] - rgba[j - 3])
      mag[x] += Math.abs(dy) + Math.floor(Math.abs(dr) / 2) + Math.floor(Math.abs(db) / 4)
      sumY[x] += dy
      sumR[x] += dr
      sumB[x] += db
    }
  }
  const mid = seed.x + Math.floor(seed.w / 2)
  // Nearest edge among the strong ones: the outer edge of a hand beside the
  // spine can be sharper than the spine's own edge, but a clearly stronger
  // edge wins, and a comparable one that is further away loses.
  const pick = (from: number, to: number, step: number): number => {
    let maxMag = 0
    for (let x = from; step > 0 ? x <= to : x >= to; x += step) if (mag[x] > maxMag) maxMag = mag[x]
    const need = Math.floor((maxMag * 7) / 10)
    for (let x = from; step > 0 ? x <= to : x >= to; x += step)
      if (mag[x] >= need && mag[x] > 0) return x
    return -1
  }
  const left = pick(mid - 1, xLo, -1)
  const right = pick(mid + 1, xHi, 1)
  const minEdge = (y1 - y0) * 2
  if (left < 0 || right < 0 || mag[left] < minEdge || mag[right] < minEdge) return seed
  // Both edges must bound one object: either they face each other (brighter
  // on one side, darker on the other), or the colour just inside them matches
  // - a lit hand can make both outer edges step the same way, while the spine
  // between them stays one surface.
  const facing = sumY[left] * sumY[right] + sumR[left] * sumR[right] + sumB[left] * sumB[right] < 0
  if (!facing && !sameInterior(rgba, width, y0, y1, left, right)) return seed
  const w = right - left + 1
  if (w * 100 < seed.w * 80 || w > seed.w * 4) return seed

  // Vertical: the same surface walk along rows, over the refined columns.
  const inset = Math.max(1, Math.floor(w / 6))
  const colFrom = left + inset
  const colTo = right - inset
  const cols = colTo - colFrom + 1
  if (cols < 1) return { x: left, y: seed.y, w, h: seed.h, score: seed.score }
  const rowY = new Int32Array(height)
  const rowR = new Int32Array(height)
  const rowB = new Int32Array(height)
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = colFrom; x <= colTo; x++) {
      const j = (row + x) * 4
      rowY[y] += luma(j)
      rowR[y] += rgba[j] - rgba[j + 1]
      rowB[y] += 2 * rgba[j + 2] - rgba[j] - rgba[j + 1]
    }
  }
  // Compare every row to the seed's own average colour instead of the row
  // next to it: a logo or a colour band inside the spine is only a small
  // departure, while crossing onto the hand or the table changes everything.
  const refSum = (arr: Int32Array): number => {
    let sum = 0
    for (let y = seed.y; y < seed.y + seed.h; y++) sum += arr[y]
    return sum
  }
  const nRef = seed.h * cols
  const refY = Math.trunc(refSum(rowY) / nRef)
  const refR = Math.trunc(refSum(rowR) / nRef)
  const refB = Math.trunc(refSum(rowB) / nRef)
  const rowJump = (y: number): number => {
    const dy = Math.trunc(rowY[y] / cols) - refY
    const dr = Math.trunc(rowR[y] / cols) - refR
    const db = Math.trunc(rowB[y] / cols) - refB
    return Math.abs(dy) + Math.floor(Math.abs(dr) / 2) + Math.floor(Math.abs(db) / 4)
  }
  const limit = 90
  const yLo = Math.max(0, seed.y - seed.h)
  const yHi = Math.min(height - 1, seed.y + seed.h * 2)
  let top = seed.y
  for (let y = seed.y - 1; y >= yLo; y--) {
    if (rowJump(y) > limit) break
    top = y
  }
  let bottom = seed.y + seed.h - 1
  for (let y = seed.y + seed.h; y <= yHi; y++) {
    if (rowJump(y) > limit) break
    bottom = y
  }
  if (top <= yLo) top = seed.y
  if (bottom >= yHi) bottom = seed.y + seed.h - 1
  if (bottom - top + 1 > seed.h * 2) {
    top = seed.y
    bottom = seed.y + seed.h - 1
  }
  return { x: left, y: top, w, h: bottom - top + 1, score: seed.score }
}

/** Mean colour of a 4-column strip just inside each edge, compared as one surface. */
function sameInterior(
  rgba: ArrayLike<number>,
  width: number,
  y0: number,
  y1: number,
  left: number,
  right: number,
): boolean {
  const rows = y1 - y0
  if (rows < 1 || right - left < 12) return false
  let ly = 0
  let lr = 0
  let lb = 0
  let ry = 0
  let rr = 0
  let rb = 0
  for (let y = y0; y < y1; y++) {
    const row = y * width
    for (let d = 2; d < 6; d++) {
      const a = (row + left + d) * 4
      const b = (row + right - d) * 4
      ly += Math.floor((rgba[a] * 299 + rgba[a + 1] * 587 + rgba[a + 2] * 114) / 1000)
      lr += rgba[a] - rgba[a + 1]
      lb += 2 * rgba[a + 2] - rgba[a] - rgba[a + 1]
      ry += Math.floor((rgba[b] * 299 + rgba[b + 1] * 587 + rgba[b + 2] * 114) / 1000)
      rr += rgba[b] - rgba[b + 1]
      rb += 2 * rgba[b + 2] - rgba[b] - rgba[b + 1]
    }
  }
  const n = rows * 4
  const dy = Math.trunc(ly / n) - Math.trunc(ry / n)
  const dr = Math.trunc(lr / n) - Math.trunc(rr / n)
  const db = Math.trunc(lb / n) - Math.trunc(rb / n)
  return Math.abs(dy) + Math.floor(Math.abs(dr) / 2) + Math.floor(Math.abs(db) / 4) <= 60
}

/** A region of an image, in shares of its size. */
export interface Area {
  x: number
  y: number
  w: number
  h: number
}

/**
 * Grows an area by a share of its own size on every side and clamps it to the
 * frame: the aimed region is a prior, not a hard cut, so a slightly off
 * outline still keeps the whole book.
 */
export function expandArea(area: Area, margin: number): Area {
  const x0 = Math.max(0, area.x - area.w * margin)
  const y0 = Math.max(0, area.y - area.h * margin)
  const x1 = Math.min(1, area.x + area.w * (1 + margin))
  const y1 = Math.min(1, area.y + area.h * (1 + margin))
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/**
 * Picks the region that looks like a book spine - taller than wide, near the
 * middle, strongest - and stacks the regions aligned with it (a spine often
 * splits into several blobs along its text). Only regions overlapping the
 * seed itself are stacked, and the result may not grow much wider than the
 * seed: a hand beside the spine overlaps the growing union, but never the
 * spine, so it must not be pulled in.
 */
export function locateSpine(regions: Region[], width: number, height: number): Region | null {
  if (regions.length === 0) return null
  const center = width / 2
  const near = (r: Region) => Math.abs(r.x + r.w / 2 - center) <= width * 0.35
  const tall = regions.filter((r) => r.h * 100 >= r.w * 120 && near(r))
  // No spine-shaped region: rather than crop a caption or a page of text,
  // leave the heuristic outline alone.
  if (tall.length === 0) return null
  const seed = tall.reduce((a, b) => (b.score > a.score ? b : a))
  const seedX0 = seed.x
  const seedX1 = seed.x + seed.w
  const maxWidth = seed.w * 2
  let x0 = seedX0
  let y0 = seed.y
  let x1 = seedX1
  let y1 = seed.y + seed.h
  for (const r of regions) {
    if (r === seed) continue
    const overlap = Math.min(seedX1, r.x + r.w) - Math.max(seedX0, r.x)
    if (overlap * 2 < Math.min(seed.w, r.w)) continue
    if (Math.max(x1, r.x + r.w) - Math.min(x0, r.x) > maxWidth) continue
    if (r.y > y1 + height * 0.1 || r.y + r.h < y0 - height * 0.1) continue
    x0 = Math.min(x0, r.x)
    y0 = Math.min(y0, r.y)
    x1 = Math.max(x1, r.x + r.w)
    y1 = Math.max(y1, r.y + r.h)
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, score: seed.score }
}
