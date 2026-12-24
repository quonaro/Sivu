import { describe, expect, it, vi } from 'vitest'
import {
  CROP_ASPECT,
  clampCrop,
  displayRect,
  MAX_ZOOM,
  sourceRect,
  wallpaperDataUrl,
} from './wallpaper'

const frame = { width: 300, height: 400 }
const wide = { width: 3000, height: 2000 }
const tall = { width: 1000, height: 3000 }

describe('wallpaper crop math', () => {
  it('uses the same 3:4 portrait ratio as the built-in wallpapers', () => {
    expect(CROP_ASPECT).toBe(0.75)
    expect(frame.width / frame.height).toBeCloseTo(CROP_ASPECT)
  })

  it('covers the frame and centers wide or tall images at zoom 1', () => {
    const wideRect = displayRect({ zoom: 1, x: 0, y: 0 }, frame, wide)
    expect(wideRect.height).toBe(400)
    expect(wideRect.width).toBe(600)
    expect(wideRect.left).toBe(-150)
    expect(wideRect.top).toBe(0)

    const tallRect = displayRect({ zoom: 1, x: 0, y: 0 }, frame, tall)
    expect(tallRect.width).toBe(300)
    expect(tallRect.height).toBe(900)
    expect(tallRect.left).toBe(0)
    expect(tallRect.top).toBe(-250)
  })

  it('clamps zoom and keeps image edges outside the frame', () => {
    expect(clampCrop({ zoom: 0.2, x: 0, y: 0 }, frame, wide).zoom).toBe(1)
    expect(clampCrop({ zoom: 99, x: 0, y: 0 }, frame, wide).zoom).toBe(MAX_ZOOM)

    expect(clampCrop({ zoom: 1, x: 500, y: 500 }, frame, wide)).toEqual({
      zoom: 1,
      x: 150,
      y: 0,
    })
    expect(clampCrop({ zoom: 2, x: 9999, y: -9999 }, frame, tall)).toMatchObject({
      zoom: 2,
      x: 150,
      y: -700,
    })
  })

  it('maps the crop back to source pixels', () => {
    expect(sourceRect({ zoom: 1, x: 0, y: 0 }, frame, wide)).toEqual({
      x: 750,
      y: 0,
      width: 1500,
      height: 2000,
    })
    const tallSource = sourceRect({ zoom: 1, x: 0, y: 0 }, frame, tall)
    expect(tallSource.x).toBe(0)
    expect(tallSource.y).toBeCloseTo(833.333, 3)
    expect(tallSource.width).toBeCloseTo(1000, 3)
    expect(tallSource.height).toBeCloseTo(1333.333, 3)
    const zoomed = sourceRect({ zoom: 2, x: 0, y: 0 }, frame, wide)
    expect(zoomed.width).toBe(750)
    expect(zoomed.height).toBe(1000)
    expect(zoomed.x).toBe(1125)
  })

  it('renders the cropped region onto a 1080 × 1440 JPEG canvas', () => {
    const drawImage = vi.fn()
    const toDataURL = vi.fn(() => 'data:image/jpeg;base64,cropped')
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue({ drawImage, toDataURL, imageSmoothingQuality: 'low' } as never)
    const canvasToDataUrl = vi
      .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
      .mockReturnValue('data:image/jpeg;base64,cropped')

    const result = wallpaperDataUrl({} as CanvasImageSource, wide, { zoom: 1, x: 0, y: 0 }, frame)
    expect(result).toBe('data:image/jpeg;base64,cropped')
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 750, 0, 1500, 2000, 0, 0, 1080, 1440)
    expect(canvasToDataUrl).toHaveBeenCalledWith('image/jpeg', 0.84)
    expect(getContext).toHaveBeenCalledWith('2d')
    getContext.mockRestore()
    canvasToDataUrl.mockRestore()
  })
})
