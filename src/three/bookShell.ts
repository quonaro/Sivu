import { bookDims } from '../bookSize'
import type { BookSize } from '../types'

/** A box piece of the closed-book shell, in world units. */
export interface ShellPart {
  width: number
  height: number
  depth: number
  x: number
  y: number
  z: number
}

export interface BookShell {
  front: ShellPart
  back: ShellPart
  spine: ShellPart
  boardT: number
  dims: ReturnType<typeof bookDims>
}

/**
 * Geometry of the boards and spine. The front/back boards start at the spine's
 * inner face instead of running under it: overlapping coplanar faces made the
 * spine edge z-fight and flicker while the book was rotated.
 */
export function bookShell(size?: Partial<BookSize> | null): BookShell {
  const dims = bookDims(size)
  const boardT = Math.min(0.014 * dims.height, dims.depth * 0.24)
  const boardW = Math.max(0.002, dims.width - boardT)
  const boardX = boardT / 2
  const boardZ = dims.depth / 2 - boardT / 2
  return {
    dims,
    boardT,
    front: { width: boardW, height: dims.height, depth: boardT, x: boardX, y: 0, z: boardZ },
    back: { width: boardW, height: dims.height, depth: boardT, x: boardX, y: 0, z: -boardZ },
    spine: {
      width: boardT,
      height: dims.height,
      depth: dims.depth,
      x: -dims.width / 2 + boardT / 2,
      y: 0,
      z: 0,
    },
  }
}
