import { describe, expect, it } from 'vitest'
import { paintCoverMaterial, resolveCoverTexture } from './material'

function stubCtx() {
  const arcs: number[][] = []
  const alphas: number[] = []
  const rects: number[][] = []
  const ctx = {
    globalAlpha: 1,
    fillStyle: '',
    beginPath: () => {},
    arc: (...args: number[]) => arcs.push(args),
    fill: () => {
      alphas.push(ctx.globalAlpha)
    },
    fillRect: (...args: number[]) => rects.push(args),
    createPattern: () => null,
  } as unknown as CanvasRenderingContext2D
  return { ctx, arcs, alphas, rects }
}

describe('resolveCoverTexture', () => {
  it('accepts the three materials and falls back to paper for anything else', () => {
    expect(resolveCoverTexture('paper')).toBe('paper')
    expect(resolveCoverTexture('smooth')).toBe('smooth')
    expect(resolveCoverTexture('comic')).toBe('comic')
    expect(resolveCoverTexture(undefined)).toBe('paper')
    expect(resolveCoverTexture('leather')).toBe('paper')
  })
})

describe('paintCoverMaterial', () => {
  it('leaves the smooth surface flat without any overlay', () => {
    const { ctx, arcs, rects } = stubCtx()
    paintCoverMaterial(ctx, 384, 522, 'smooth')
    expect(arcs).toHaveLength(0)
    expect(rects).toHaveLength(0)
  })

  it('prints translucent halftone dots across the whole comic face and resets alpha', () => {
    const { ctx, arcs, alphas } = stubCtx()
    paintCoverMaterial(ctx, 384, 522, 'comic')
    expect(arcs.length).toBeGreaterThan(800)
    expect(alphas.every((alpha) => alpha === 0.45)).toBe(true)
    // The first dot sits half a step from the corner, not only on the lower half.
    expect(arcs[0]?.[1]).toBeLessThan(20)
    expect(ctx.globalAlpha).toBe(1)
  })

  it('scales comic dots with the baked face height so they stay visible in 3D', () => {
    const small = stubCtx()
    const large = stubCtx()
    paintCoverMaterial(small.ctx, 384, 522, 'comic')
    paintCoverMaterial(large.ctx, 768, 1044, 'comic')
    expect(large.arcs[0]?.[2]).toBeCloseTo((small.arcs[0]?.[2] ?? 0) * 2, 1)
  })

  it('paints paper grain across the face and resets alpha', () => {
    const { ctx, rects } = stubCtx()
    paintCoverMaterial(ctx, 384, 522, 'paper')
    expect(rects.length).toBeGreaterThan(100)
    expect(rects.some(([, y]) => y > 100)).toBe(true)
    expect(rects.some(([x]) => x > 100)).toBe(true)
    expect(ctx.globalAlpha).toBe(1)
  })
})
