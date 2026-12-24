// Glue between the frame detector and the scan preview: it maps video
// coordinates onto the stage and smooths the noisy per-frame result so the
// outline does not jitter while the detector re-runs a few times per second.

import type { Rect } from './engine/detect'

export interface Size {
  width: number
  height: number
}

/** Share of the smaller rect inside the bigger one, from 0 (apart) to 1 (equal). */
export function iou(a: Rect, b: Rect): number {
  const overlapW = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const overlapH = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  if (overlapW <= 0 || overlapH <= 0) return 0
  const overlap = overlapW * overlapH
  const union = a.w * a.h + b.w * b.h - overlap
  return union > 0 ? Math.min(1, overlap / union) : 0
}

/** Moves a towards b; weight is how much of b is taken (0 keeps a, 1 takes b). */
export function blend(a: Rect, b: Rect, weight: number): Rect {
  const keep = 1 - weight
  return {
    x: a.x * keep + b.x * weight,
    y: a.y * keep + b.y * weight,
    w: a.w * keep + b.w * weight,
    h: a.h * keep + b.h * weight,
  }
}

/**
 * Maps a rect in video pixels onto the stage element, which shows the video
 * with object-fit: cover (so it is scaled to fill and cropped). Fractions of
 * the stage come out; null when either size is unknown.
 */
export function toStageRect(rect: Rect, video: Size, stage: Size): Rect | null {
  if (!video.width || !video.height || !stage.width || !stage.height) return null
  const scale = Math.max(stage.width / video.width, stage.height / video.height)
  const shownW = video.width * scale
  const shownH = video.height * scale
  const offsetX = (stage.width - shownW) / 2
  const offsetY = (stage.height - shownH) / 2
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  const left = (offsetX + rect.x * scale) / stage.width
  const top = (offsetY + rect.y * scale) / stage.height
  const right = (offsetX + (rect.x + rect.w) * scale) / stage.width
  const bottom = (offsetY + (rect.y + rect.h) * scale) / stage.height
  return {
    x: clamp(left),
    y: clamp(top),
    w: clamp(right) - clamp(left),
    h: clamp(bottom) - clamp(top),
  }
}

/**
 * Share the aimed outline grows by on every side when the detector refines
 * the crop: the live outline is a rough prior, not a hard cut.
 */
export const REFINE_MARGIN = 0.15

/**
 * True when a refined box still belongs to the aimed outline: it stays inside
 * the aim grown by margin on every side and overlaps the aim itself. The
 * saliency model can latch onto another subject in the photo (a face next to
 * the spine), so a box that drifts away must not replace the crop.
 */
export function fitsAim(found: Rect, aim: Rect, margin: number, slack = 1e-6): boolean {
  if (!aim.w || !aim.h || !found.w || !found.h) return false
  const padX = aim.w * margin
  const padY = aim.h * margin
  if (
    found.x < aim.x - padX - slack ||
    found.y < aim.y - padY - slack ||
    found.x + found.w > aim.x + aim.w + padX + slack ||
    found.y + found.h > aim.y + aim.h + padY + slack
  ) {
    return false
  }
  const overlapW = Math.min(found.x + found.w, aim.x + aim.w) - Math.max(found.x, aim.x)
  const overlapH = Math.min(found.y + found.h, aim.y + aim.h) - Math.max(found.y, aim.y)
  if (overlapW <= 0 || overlapH <= 0) return false
  const smaller = Math.min(found.w * found.h, aim.w * aim.h)
  return smaller > 0 && (overlapW * overlapH) / smaller >= 0.25
}

/** Two rects this close are the same object, just a little shaky. */
const MATCH = 0.4
/** How much of a fresh detection is blended into the current outline. */
const FOLLOW = 0.35
/** Misses tolerated before the outline is dropped (detector runs ~4/s). */
const MISSES_BEFORE_CLEAR = 8

/**
 * Keeps the outline steady: a rect close to the current one is blended into
 * it, a different one has to show up twice before it replaces it, and a short
 * run of misses keeps the last good outline so it does not blink.
 */
export class RectTracker {
  private stable: Rect | null = null
  private candidate: Rect | null = null
  private hits = 0
  private misses = 0

  get current(): Rect | null {
    return this.stable
  }

  reset(): void {
    this.stable = null
    this.candidate = null
    this.hits = 0
    this.misses = 0
  }

  push(rect: Rect | null): Rect | null {
    if (!rect) {
      this.misses += 1
      if (this.misses >= MISSES_BEFORE_CLEAR) this.reset()
      return this.stable
    }
    this.misses = 0
    if (this.stable && iou(this.stable, rect) >= MATCH) {
      this.stable = blend(this.stable, rect, FOLLOW)
      this.candidate = null
      this.hits = 0
      return this.stable
    }
    if (this.candidate && iou(this.candidate, rect) >= MATCH) {
      this.candidate = blend(this.candidate, rect, 0.5)
      this.hits += 1
    } else {
      this.candidate = rect
      this.hits = 0
    }
    if (this.hits >= 1) {
      this.stable = this.candidate
      this.candidate = null
      this.hits = 0
    }
    return this.stable
  }
}
