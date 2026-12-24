import { describe, expect, it } from 'vitest'
import { bookFaceRatios, DEFAULT_BOOK_SIZE } from './bookSize'
import {
  clampIndex,
  fitShelfTitleSize,
  insertIndexAt,
  MAX_BOOK_H,
  MIN_BOOK_H,
  shelfBookBox,
  shelfBooksWidth,
  shelfColumnWidth,
  shelfColumns,
  shelfFitWidth,
  shelfRowHeight,
  shelfHasRoom,
  shelfRows,
  shelfScale,
  shelfSpineBox,
  SHELF_BOOK_HEIGHT_SCALE,
  SHELF_TITLE_FONT_MAX,
  SHELF_TITLE_FONT_MIN,
  THUMB_BOOK_H,
  THUMB_BOOK_W,
  thumbnailBookBox,
  spinePalette,
  WIDE_LAYOUT_MIN_WIDTH,
} from './shelf'

describe('bookFaceRatios', () => {
  it('derives cover and spine ratios from the physical size or the default book', () => {
    expect(bookFaceRatios({ width: 200, height: 200, thickness: 40 })).toEqual({
      cover: 1,
      spine: 0.2,
    })
    expect(bookFaceRatios()).toEqual({
      cover: DEFAULT_BOOK_SIZE.width / DEFAULT_BOOK_SIZE.height,
      spine: DEFAULT_BOOK_SIZE.thickness / DEFAULT_BOOK_SIZE.height,
    })
  })
})

describe('shelfBookBox', () => {
  it('uses unclamped physical proportions for the face-out 3D book', () => {
    const square = shelfBookBox(300, { width: 200, height: 200, thickness: 40 })
    expect(square).toEqual({ width: 180, height: 180, depth: 36 })
    const tall = shelfBookBox(300, { width: 110, height: 220, thickness: 20 })
    expect(tall).toEqual({ width: 99, height: 198, depth: 18 })
  })

  it('clamps only the uniform height so extreme formats stay proportional', () => {
    const giant = shelfBookBox(1000, { width: 400, height: 400, thickness: 120 })
    expect(giant).toEqual({ width: MAX_BOOK_H, height: MAX_BOOK_H, depth: 60 })
    const tiny = shelfBookBox(10, { width: 80, height: 80, thickness: 2 })
    expect(tiny).toEqual({ width: MIN_BOOK_H, height: MIN_BOOK_H, depth: 3.4 })
    expect(giant.width / giant.height).toBeCloseTo(1)
    expect(tiny.depth / tiny.height).toBeCloseTo(2 / 80)
  })

  it('uses the default physical book when the size is missing regardless of pages', () => {
    const box = shelfBookBox(900)
    expect(box).toEqual(shelfBookBox(100))
    expect(box.height).toBe(Math.round(DEFAULT_BOOK_SIZE.height * SHELF_BOOK_HEIGHT_SCALE))
    expect(box.width / box.height).toBeCloseTo(
      DEFAULT_BOOK_SIZE.width / DEFAULT_BOOK_SIZE.height,
      2,
    )
    expect(box.depth / box.height).toBeCloseTo(
      DEFAULT_BOOK_SIZE.thickness / DEFAULT_BOOK_SIZE.height,
      2,
    )
  })
})

describe('thumbnailBookBox', () => {
  it('fits inside the thumbnail bounds with physical proportions', () => {
    const box = thumbnailBookBox(300, { width: 200, height: 200, thickness: 40 })
    expect(box).toEqual({ width: 62, height: 62, depth: 12.4 })
    expect(box.width).toBeLessThanOrEqual(THUMB_BOOK_W)
    expect(box.height).toBeLessThanOrEqual(THUMB_BOOK_H)
  })

  it('scales tall and wide formats without distorting thickness', () => {
    const tall = thumbnailBookBox(300, { width: 110, height: 220, thickness: 20 })
    expect(tall.width).toBe(42)
    expect(tall.height).toBe(84)
    expect(tall.depth / tall.height).toBeCloseTo(20 / 220, 2)
    const wide = thumbnailBookBox(900, { width: 300, height: 100, thickness: 20 })
    expect(wide.width).toBeLessThanOrEqual(THUMB_BOOK_W)
    expect(wide.height).toBeLessThanOrEqual(THUMB_BOOK_H)
    expect(wide.width / wide.height).toBeCloseTo(3, 2)
    expect(wide.depth / wide.height).toBeCloseTo(0.2, 2)
  })
})

describe('shelfSpineBox', () => {
  it('uses one uniform physical scale for the visible spine and cover depth', () => {
    expect(shelfSpineBox(300, { width: 200, height: 200, thickness: 40 })).toEqual({
      width: 36,
      height: 180,
      depth: 180,
    })
    expect(shelfSpineBox(300, { width: 110, height: 220, thickness: 20 })).toEqual({
      width: 18,
      height: 198,
      depth: 99,
    })
  })

  it('keeps thin spines proportional instead of clamping them to a minimum width', () => {
    const thin = shelfSpineBox(300, { width: 140, height: 200, thickness: 8 })
    expect(thin.width / thin.height).toBeCloseTo(8 / 200, 2)
    expect(thin.depth / thin.height).toBeCloseTo(140 / 200, 2)
  })

  it('matches the UV and 3D face ratios when the physical size is missing', () => {
    const box = shelfSpineBox(900)
    const ratios = bookFaceRatios()
    expect(box.width / box.height).toBeCloseTo(ratios.spine, 2)
    expect(box.depth / box.height).toBeCloseTo(ratios.cover, 2)
  })
})

describe('wide layout scale and cabinet columns', () => {
  it('keeps phone widths at base scale and grows books on wide screens', () => {
    expect(shelfScale(393)).toBe(1)
    expect(shelfScale(WIDE_LAYOUT_MIN_WIDTH - 1)).toBe(1)
    expect(shelfScale(1100)).toBe(1.15)
    expect(shelfScale(1600)).toBe(1.28)
    expect(shelfScale(2100)).toBe(1.42)
  })

  it('splits the viewport into equal cabinet columns matching the CSS grid', () => {
    expect(shelfColumns(800)).toBe(1)
    expect(shelfColumnWidth(800)).toBe(800)
    expect(shelfColumns(1100)).toBe(2)
    expect(shelfColumnWidth(1100)).toBeCloseTo((1100 - 32 - 16) / 2)
    expect(shelfColumns(1920)).toBe(3)
    expect(shelfColumnWidth(1920)).toBeCloseTo((1920 - 32 - 2 * 16) / 3)
    expect(shelfColumns(2560)).toBe(4)
    expect(shelfColumnWidth(2560)).toBeCloseTo((2560 - 32 - 3 * 16) / 4)
  })

  it('fits one fixed row height per cabinet to its tallest clamped book at every scale', () => {
    const giant = { size: { width: 400, height: 400, thickness: 120 } }
    const short = { size: { width: 130, height: 170, thickness: 25 } }
    for (const scale of [1, 1.15, 1.28, 1.42]) {
      const tallest = shelfBookBox(undefined, giant.size, scale).height
      // Row padding is 12px above and 36px below the books.
      expect(shelfRowHeight(scale, [giant])).toBe(tallest + 48)
      expect(shelfRowHeight(scale, [short, giant])).toBe(tallest + 48)
      expect(shelfRowHeight(scale, [short])).toBe(
        shelfBookBox(undefined, short.size, scale).height + 48,
      )
      expect(shelfRowHeight(scale, [short])).toBeGreaterThan(77)
      // Empty cabinets reserve the default trade-paperback height.
      expect(shelfRowHeight(scale)).toBe(shelfBookBox(undefined, undefined, scale).height + 48)
    }
    expect(shelfRowHeight(1, [giant])).toBe(248)
    expect(shelfRowHeight(1.15, [giant])).toBe(278)
    expect(shelfRowHeight(1, [short])).toBe(48 + 153)
  })

  it('scales boxes, row widths and capacity consistently', () => {
    const square = { width: 200, height: 200, thickness: 40 }
    expect(shelfBookBox(300, square, 1.5)).toEqual({ width: 270, height: 270, depth: 54 })
    expect(shelfSpineBox(300, square, 1.5)).toEqual({ width: 54, height: 270, depth: 270 })

    // Thick 40 mm books: base 36 px spine, 41.4 px at the 1.15 tier.
    const thick = { width: 140, height: 200, thickness: 40 }
    const books = Array.from({ length: 6 }, () => ({ size: thick }))
    expect(shelfBooksWidth(books, 1.15)).toBeCloseTo(248.4, 2)
    expect(shelfHasRoom(books, { size: thick }, 280, 1.15)).toBe(false)
    expect(shelfHasRoom(books.slice(0, 5), { size: thick }, 280, 1.15)).toBe(true)
    const overflowing = Array.from({ length: 7 }, (_, index) => ({
      id: `book-${index}`,
      size: thick,
    }))
    expect(shelfRows(overflowing, 280, 1.15).map((row) => row.length)).toEqual([6, 1])
  })
})

describe('shelf capacity', () => {
  const thick = { width: 140, height: 200, thickness: 40 }

  it('subtracts shelf and row padding from the viewport width', () => {
    // 10px shelf padding on each side, 10px left row padding and 39px on the
    // right (2px plank inset + 29px projected right end + 8px books gap).
    expect(shelfFitWidth(393)).toBe(324)
    expect(shelfFitWidth(200)).toBe(131)
    expect(shelfFitWidth(20)).toBe(0)
  })

  it('sums spine widths and rejects a book that would cross the shelf end', () => {
    const books = Array.from({ length: 5 }, () => ({ size: thick }))
    expect(shelfSpineBox(undefined, thick).width).toBe(36)
    expect(shelfBooksWidth(books)).toBe(180)
    expect(shelfHasRoom(books, { size: thick }, 200)).toBe(false)
    expect(shelfHasRoom(books.slice(0, 4), { size: thick }, 200)).toBe(true)
  })

  it('splits overflowing books into row-sized groups in order', () => {
    const books = Array.from({ length: 8 }, (_, index) => ({
      id: `book-${index}`,
      size: thick,
    }))
    const rows = shelfRows(books, 200)
    expect(rows.map((row) => row.map((book) => book.id))).toEqual([
      books.slice(0, 5).map((book) => book.id),
      books.slice(5).map((book) => book.id),
    ])
    expect(rows.flat()).toEqual(books)
  })

  it('keeps an oversized single book in its own row instead of dropping it', () => {
    const tiny = { id: 'a', size: { width: 140, height: 200, thickness: 80 } }
    const oversized = { id: 'b', size: { width: 140, height: 200, thickness: 80 } }
    expect(shelfRows([tiny, oversized], 0)).toEqual([[tiny], [oversized]])
    expect(shelfRows([], 200)).toEqual([])
  })
})

describe('spinePalette', () => {
  it('is deterministic per seed', () => {
    expect(spinePalette('Идиот')).toEqual(spinePalette('Идиот'))
  })

  it('returns usable css colors', () => {
    const palette = spinePalette('Мастер и Маргарита')
    for (const color of Object.values(palette)) expect(color).toMatch(/^hsl\(/)
  })
})

describe('insertIndexAt', () => {
  const rects = [
    { left: 0, right: 20 },
    { left: 20, right: 40 },
    { left: 40, right: 60 },
  ]

  it('returns 0 left of the first spine center', () => {
    expect(insertIndexAt(5, rects)).toBe(0)
  })

  it('counts centers left of the pointer', () => {
    expect(insertIndexAt(25, rects)).toBe(1)
    expect(insertIndexAt(45, rects)).toBe(2)
    expect(insertIndexAt(100, rects)).toBe(3)
  })

  it('handles an empty shelf', () => {
    expect(insertIndexAt(42, [])).toBe(0)
  })
})

describe('clampIndex', () => {
  it('clamps into the list bounds', () => {
    expect(clampIndex(-3, 5)).toBe(0)
    expect(clampIndex(2, 5)).toBe(2)
    expect(clampIndex(9, 5)).toBe(5)
  })
})

describe('fitShelfTitleSize', () => {
  it('keeps the max size when the title fits', () => {
    expect(fitShelfTitleSize(200, 180)).toBe(SHELF_TITLE_FONT_MAX)
    expect(fitShelfTitleSize(200, 200)).toBe(SHELF_TITLE_FONT_MAX)
  })

  it('shrinks proportionally to fit a long title', () => {
    // 350 px at 25 px → 150 px available ⇒ 25 * 150 / 350 = 10.7, clamped up to min.
    expect(fitShelfTitleSize(150, 350)).toBe(SHELF_TITLE_FONT_MIN)
    // 300 px at 25 px → 200 px available ⇒ 16.6 ⇒ 16 px.
    expect(fitShelfTitleSize(200, 300)).toBe(16)
  })

  it('returns max when layout is not measurable yet', () => {
    expect(fitShelfTitleSize(0, 300)).toBe(SHELF_TITLE_FONT_MAX)
    expect(fitShelfTitleSize(200, 0)).toBe(SHELF_TITLE_FONT_MAX)
  })
})
