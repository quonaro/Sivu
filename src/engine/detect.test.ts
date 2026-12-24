/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { detectBook, toGray } from './detect'

// Parity contract shared with engine/detect_test.go - change both sides together.

function readPGM(name: string): { gray: Uint8Array; width: number; height: number } {
  const raw = readFileSync(resolve('engine/testdata', name))
  const space = (c: number) => c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09
  const fields: string[] = []
  let i = 0
  while (fields.length < 4) {
    while (i < raw.length && space(raw[i])) i++
    if (raw[i] === 0x23) {
      while (i < raw.length && raw[i] !== 0x0a) i++
      continue
    }
    const start = i
    while (i < raw.length && !space(raw[i])) i++
    fields.push(raw.subarray(start, i).toString())
  }
  i++
  const width = Number(fields[1])
  const height = Number(fields[2])
  expect(fields[0]).toBe('P5')
  return { gray: raw.subarray(i, i + width * height), width, height }
}

describe('detectBook', () => {
  // Grayscale stills of a hand-held book: the box has to land on the spine,
  // not on the arm or the background.
  const frames: Array<[string, { x: number; y: number; w: number; h: number }]> = [
    ['spine-tilted.pgm', { x: 29, y: 83, w: 26, h: 64 }],
    ['spine-upright.pgm', { x: 36, y: 21, w: 19, h: 140 }],
    ['spine-hand.pgm', { x: 38, y: 25, w: 18, h: 136 }],
    ['spine-shelf.pgm', { x: 38, y: 23, w: 18, h: 138 }],
  ]

  it.each(frames)('finds the spine in %s', (name, want) => {
    const { gray, width, height } = readPGM(name)
    const got = detectBook(gray, width, height)
    expect(got).toEqual(want)
    expect(want.w).toBeLessThan(width / 2)
    expect(want.h).toBeLessThan((height * 9) / 10)
  })

  it('finds a front/back cover portrait, not only a narrow spine', () => {
    const width = 96
    const height = 128
    const frame = new Uint8Array(width * height)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        frame[y * width + x] = x >= 18 && x < 78 && y >= 20 && y < 108 ? 200 : 30
      }
    }
    expect(detectBook(frame, width, height)).toEqual({ x: 17, y: 19, w: 60, h: 88 })
  })

  it('finds a bright rectangle on a dark background', () => {
    const width = 96
    const height = 128
    const frame = new Uint8Array(width * height)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        frame[y * width + x] = x >= 30 && x < 66 && y >= 20 && y < 108 ? 200 : 30
      }
    }
    expect(detectBook(frame, width, height)).toEqual({ x: 29, y: 19, w: 36, h: 88 })
  })

  it('stays near the middle of the frame', () => {
    // A very strong object near the left border and a weaker book in the
    // middle: the guide frame is where the book is, so the border object must
    // not win.
    const width = 96
    const height = 128
    const frame = new Uint8Array(width * height)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        frame[y * width + x] = x >= 40 && x < 56 ? 120 : x >= 2 && x < 14 ? 240 : 60
      }
    }
    expect(detectBook(frame, width, height)).toEqual({ x: 39, y: 0, w: 16, h: 128 })
  })

  it('finds nothing in an even field or in noise', () => {
    const even = new Uint8Array(96 * 128).fill(128)
    expect(detectBook(even, 96, 128)).toBeNull()

    const noise = new Uint8Array(96 * 128)
    let state = 12345
    for (let i = 0; i < noise.length; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0
      noise[i] = 128 + ((state >>> 24) % 40) - 20
    }
    expect(detectBook(noise, 96, 128)).toBeNull()
  })

  it('rejects tiny frames and short buffers', () => {
    expect(detectBook(new Uint8Array(15 * 64), 15, 64)).toBeNull()
    expect(detectBook(new Uint8Array(10), 64, 64)).toBeNull()
  })
})

describe('toGray', () => {
  it('converts RGBA to luminance', () => {
    const rgba = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 0, 255, 0, 0, 255])
    expect(Array.from(toGray(rgba, 3, 1))).toEqual([255, 0, 76])
  })
})
