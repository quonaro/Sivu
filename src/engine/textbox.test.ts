import { describe, expect, it } from 'vitest'
import { textBoxes } from './textbox'

// Parity contract shared with engine/textbox_test.go - change both sides together.
describe('textBoxes', () => {
  it('keeps a strong line, drops a faint blob and a speck', () => {
    const w = 64
    const h = 96
    const prob = new Uint8Array(w * h)
    const fill = (x0: number, y0: number, x1: number, y1: number, v: number) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) prob[y * w + x] = v
    }
    fill(20, 10, 30, 90, 200) // a strong vertical line of text
    fill(50, 50, 55, 55, 100) // below BOX_THRESH: dropped
    fill(5, 5, 7, 7, 255) // 4 pixels: a speck, dropped

    expect(textBoxes(prob, w, h)).toEqual([{ x: 14, y: 4, w: 22, h: 92, score: 200 }])
  })

  it('handles empty maps and short buffers', () => {
    expect(textBoxes(new Uint8Array(0), 0, 0)).toEqual([])
    expect(textBoxes(new Uint8Array(10), 8, 8)).toEqual([])
    expect(textBoxes(new Uint8Array(8 * 8), 8, 8)).toEqual([])
  })
})
