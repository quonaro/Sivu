import { describe, expect, it } from 'vitest'
import { shelfProjection, type ShelfFace } from './shelfProject'

function mappedBox(face: ShelfFace) {
  const [a, b, c, d, e, f] = face.matrix
  const corners = [
    [0, 0],
    [face.width, 0],
    [face.width, face.height],
    [0, face.height],
  ].map(([x, y]) => [a * x + c * y + e, b * x + d * y + f])
  const xs = corners.map(([x]) => x)
  const ys = corners.map(([, y]) => y)
  return {
    left: Math.min(...xs),
    top: Math.min(...ys),
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
  }
}

describe('shelfProjection', () => {
  it('reproduces the fixed 10deg/7deg CSS 3D shelf camera', () => {
    // Projected from a 29 x 98 mm spine with a 72 px cover depth.
    const p = shelfProjection({ width: 29, height: 98, depth: 72 })
    expect(p.spine.left).toBeCloseTo(-8.16, 1)
    expect(p.spine.top).toBeCloseTo(4.79, 1)
    expect(p.spine.right - p.spine.left).toBeCloseTo(30.75, 1)
    expect(p.spine.bottom - p.spine.top).toBeCloseTo(97.65, 1)

    expect(p.cover.left).toBeCloseTo(20.55, 1)
    expect(p.cover.top).toBeCloseTo(-2.04, 1)
    expect(p.cover.right - p.cover.left).toBeCloseTo(13.73, 1)
    expect(p.cover.bottom - p.cover.top).toBeCloseTo(104.47, 1)

    expect(p.pages.left).toBeCloseTo(-8.16, 1)
    expect(p.pages.top).toBeCloseTo(-2.04, 1)
    expect(p.pages.right - p.pages.left).toBeCloseTo(40.51, 1)
    expect(p.pages.bottom - p.pages.top).toBeCloseTo(6.95, 1)
  })

  it('maps each face with an affine matrix close to its projected quad', () => {
    const p = shelfProjection({ width: 14, height: 132, depth: 118 })
    for (const face of [p.spine, p.cover, p.pages]) {
      const mapped = mappedBox(face)
      expect(mapped.left).toBeCloseTo(face.left, 0)
      expect(mapped.top).toBeCloseTo(face.top, 0)
      expect(mapped.width).toBeCloseTo(face.right - face.left, 0)
      expect(mapped.height).toBeCloseTo(face.bottom - face.top, 0)
      expect(face.matrix.every(Number.isFinite)).toBe(true)
    }
    // Visual bounds include the cover edge to the right of the spine slot.
    expect(p.left).toBeLessThan(0)
    expect(p.right).toBeGreaterThan(14)
  })

  it('maps the page face perspectives exactly so it never gaps or overhangs on thick books', () => {
    const project3d = (face: ShelfFace, x: number, y: number): [number, number] => {
      const m = face.matrix3d
      const X = m[0] * x + m[4] * y + m[12]
      const Y = m[1] * x + m[5] * y + m[13]
      const W = m[3] * x + m[7] * y + m[15]
      return [X / W, Y / W]
    }
    for (const box of [
      { width: 14, height: 132, depth: 118 },
      { width: 70, height: 270, depth: 80 },
    ]) {
      const p = shelfProjection(box)
      const far = project3d(p.pages, p.pages.width, p.pages.height)
      // The far page corner meets both the cover's top-left and the spine's top-right.
      expect(far[0]).toBeCloseTo(p.cover.matrix[4], 3)
      expect(far[1]).toBeCloseTo(p.cover.matrix[5], 3)
      expect(far[0]).toBeCloseTo(p.spine.matrix[0] * box.width + p.spine.matrix[4], 2)
      expect(far[1]).toBeCloseTo(p.spine.matrix[1] * box.width + p.spine.matrix[5], 2)
      // Near corners stay exactly on the affine corners (no outward overhang).
      const near = project3d(p.pages, 0, 0)
      expect(near[0]).toBeCloseTo(p.pages.matrix[4], 3)
      expect(near[1]).toBeCloseTo(p.pages.matrix[5], 3)
    }
  })

  it('aligns the cover plane flush with the right edge of the book box', () => {
    // The cover's left edge must reach x = width (no hidden 1px inset), or the
    // top page face leaves a visible background seam along the cover corner.
    const width = 29
    const p = shelfProjection({ width, height: 98, depth: 72 })
    const [sa, sb, , , se, sf] = p.spine.matrix
    const [ce, cf] = p.cover.matrix.slice(4)
    expect(ce).toBeCloseTo(sa * width + se, 4)
    expect(cf).toBeCloseTo(sb * width + sf, 4)
  })
})
