import { describe, expect, it } from 'vitest'
import { bookDims } from '../bookSize'
import { bookShell, type ShellPart } from './bookShell'

function spans(part: ShellPart) {
  return {
    x: [part.x - part.width / 2, part.x + part.width / 2] as const,
    y: [part.y - part.height / 2, part.y + part.height / 2] as const,
    z: [part.z - part.depth / 2, part.z + part.depth / 2] as const,
  }
}

function overlaps(a: ShellPart, b: ShellPart): boolean {
  const sa = spans(a)
  const sb = spans(b)
  return (
    sa.x[0] < sb.x[1] &&
    sa.x[1] > sb.x[0] &&
    sa.y[0] < sb.y[1] &&
    sa.y[1] > sb.y[0] &&
    sa.z[0] < sb.z[1] &&
    sa.z[1] > sb.z[0]
  )
}

describe('bookShell', () => {
  it('attaches the boards to the spine without overlapping them', () => {
    for (const size of [
      undefined,
      { width: 132, height: 200, thickness: 15 },
      { width: 200, height: 200, thickness: 80 },
    ]) {
      const shell = bookShell(size)
      expect(overlaps(shell.front, shell.spine)).toBe(false)
      expect(overlaps(shell.back, shell.spine)).toBe(false)
      expect(overlaps(shell.front, shell.back)).toBe(false)
      // Flush outer edges: spine's inner face meets the front board's left face.
      expect(spans(shell.front).x[0]).toBeCloseTo(spans(shell.spine).x[1])
      expect(spans(shell.back).x[0]).toBeCloseTo(spans(shell.spine).x[1])
      expect(spans(shell.spine).x[0]).toBeCloseTo(-shell.dims.width / 2)
      expect(spans(shell.front).x[1]).toBeCloseTo(shell.dims.width / 2)
    }
  })

  it('keeps the spine a narrow slab and the boards a full-height cover', () => {
    const shell = bookShell({ width: 132, height: 200, thickness: 15 })
    expect(shell.spine.height).toBeCloseTo(bookDims().height)
    expect(shell.front.height).toBeCloseTo(shell.spine.height)
    expect(shell.spine.width).toBeCloseTo(shell.boardT)
    expect(shell.front.width + shell.boardT).toBeCloseTo(shell.dims.width)
  })
})
