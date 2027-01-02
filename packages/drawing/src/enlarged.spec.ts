import { describe, expect, it } from '@gjsify/unit'

import { clearDrawing, drawing } from './drawing.ts'
import { withRows } from './edits.ts'
import { enlarged, withNumbersBelow, withTileNumbers } from './enlarged.ts'
import { colourAt, type Picture } from './picture.ts'

const dot = drawing(['.r', '..'], { r: '#b32a45' })
const colours = (picture: Picture, places: ReadonlyArray<readonly [number, number]>) =>
  places.map(([x, y]) => colourAt(picture, x, y))

export default async () => {
  await describe('enlarged', async () => {
    await it('makes every pixel a square, and shows where nothing is drawn', async () => {
      const large = enlarged(dot, { scale: 4, hasGrid: false })
      expect([large.width, large.height]).toStrictEqual([8, 8])
      expect(
        colours(large, [
          [4, 0],
          [7, 3],
          [3, 0],
          [4, 4],
        ]),
      ).toStrictEqual(['#b32a45', '#b32a45', '#e2e2e6', '#e2e2e6'])
      expect(colours(large, [[0, 4]])).toStrictEqual(['#ceced4'])
    })

    await it('shows a picture underneath faintly, and only where this one is clear', async () => {
      const under = drawing(['r.', 'r.'], { r: '#000000' })
      const large = enlarged(withRows(dot, { 1: 'r.' }), { scale: 4, hasGrid: false, under })
      const seen = [
        [0, 0],
        [0, 4],
        [4, 4],
      ] as const
      expect(colours(large, seen)).toStrictEqual(['#939396', '#b32a45', '#e2e2e6'])
    })

    await it('leaves lines and numbers out where there is no room for them', async () => {
      expect(enlarged(dot, { scale: 4 }).width).toBe(8)
    })

    await it('draws a line between two pixels and a stronger one at each eighth', async () => {
      const large = enlarged(clearDrawing({ width: 9, height: 1 }), { scale: 20 })
      const left = large.width - 2 - 9 * 20
      const row = large.height - 10
      const line = (column: number, by = 0) => colourAt(large, left + column * 20 + by, row)
      expect([line(0), line(1), line(7), line(8), line(8, 1), line(9)]).toStrictEqual([
        '#e628a0',
        '#787882',
        '#787882',
        '#e628a0',
        '#e628a0',
        '#787882',
      ])
    })

    await it('has a number at every row, and only so many at the columns that none touches the next', async () => {
      const large = enlarged(clearDrawing({ width: 32, height: 32 }), { scale: 16 })
      const isInk = (x: number, y: number) => colourAt(large, x, y) === '#282828'
      const [left, top] = [large.width - 2 - 32 * 16, large.height - 2 - 32 * 16]
      const hasInk = (x0: number, y0: number, width: number, height: number) =>
        Array.from({ length: width * height }, (_, i) => isInk(x0 + (i % width), y0 + Math.floor(i / width))).some(
          Boolean,
        )
      const rows = Array.from({ length: 32 }, (_, y) => hasInk(0, top + y * 16, left, 16))
      expect(rows.every(Boolean)).toBe(true)
      // The gaps between the numbers at the top: at least two pixels each.
      const inked = Array.from({ length: large.width - left }, (_, x) => hasInk(left + x, 0, 1, top))
      const between = inked.map((_, x) => x).filter((x) => x > 0 && inked[x] && !inked[x - 1] && !inked[x - 3])
      expect(between.length >= 15).toBe(true)
    })

    await it('is as large as fits well, however large the picture is', async () => {
      const edge = (width: number, height: number) => {
        const large = enlarged(clearDrawing({ width, height }))
        return Math.max(large.width, large.height)
      }
      expect(edge(16, 16) > 384 && edge(16, 16) < 430).toBe(true)
      expect(edge(32, 48) > 768 && edge(32, 48) < 800).toBe(true)
      expect(edge(900, 10)).toBe(900)
    })
  })

  await describe('withTileNumbers', async () => {
    const tiles = (columns: number, rows: number): Picture => ({
      data: new Uint8Array(columns * 16 * rows * 16 * 4).fill(200),
      width: columns * 16,
      height: rows * 16,
    })
    const isInk = (picture: Picture, x: number, y: number) => colourAt(picture, x, y) === '#282828'

    await it('puts the picture beside its numbers, unchanged but for the lines', async () => {
      const large = withTileNumbers(tiles(3, 2), { width: 16, height: 16 }, { column: 1, row: 1 })
      const [left, top] = [large.width - 48, large.height - 32]
      expect([left > 0, top > 0]).toStrictEqual([true, true])
      const inside = Array.from({ length: 48 * 32 }, (_, i) =>
        colourAt(large, left + (i % 48), top + Math.floor(i / 48)),
      )
      expect(new Set(inside).size).toBe(1)
    })

    await it('numbers every second tile as the map does, also left of its first column', async () => {
      const large = withTileNumbers(tiles(4, 1), { width: 16, height: 16 }, { column: -2, row: 0 })
      const left = large.width - 64
      const isNumbered = (tile: number) =>
        Array.from({ length: 16 * (large.height - 16) }, (_, i) => [
          left + tile * 16 + (i % 16),
          Math.floor(i / 16),
        ]).some(([x, y]) => isInk(large, x, y))
      expect([0, 1, 2, 3].map(isNumbered)).toStrictEqual([true, false, true, false])
      // The line at each eighth is at column 0, the third tile.
      const line = colourAt(large, left + 32, large.height - 1)
      expect(line === colourAt(large, left + 31, large.height - 1)).toBe(false)
    })
  })

  await describe('withNumbersBelow', async () => {
    const red = { data: new Uint8Array([179, 42, 69, 255]), width: 1, height: 1 }
    const at = (x: number, isFramed: boolean, number = 7) => {
      const picture = withNumbersBelow([{ picture: red, number, isFramed }], { scale: 16, widest: 100 })
      return { picture, colour: colourAt(picture, x, 8) }
    }

    await it('frames those that are to be found, and no other', async () => {
      expect([at(0, true).colour, at(0, false).colour]).toStrictEqual(['#e628a0', '#fafafa'])
      expect([at(5, true).colour, at(5, false).colour]).toStrictEqual(['#b32a45', '#b32a45'])
    })

    await it('writes the number below, and begins a new row where one is full', async () => {
      const inkOf = (number: number) => {
        const { picture } = at(0, false, number)
        const below = Array.from({ length: picture.width * (picture.height - 20) }, (_, i) =>
          colourAt(picture, i % picture.width, 20 + Math.floor(i / picture.width)),
        )
        return below.filter((colour) => colour === '#282828').length
      }
      expect([inkOf(1) > 0, inkOf(8) > inkOf(1)]).toStrictEqual([true, true])
      const many = [1, 2, 3].map((number) => ({ picture: red, number, isFramed: false }))
      const [one, two] = [50, 100].map((widest) => withNumbersBelow(many, { scale: 16, widest }))
      expect([one.width, two.width, one.height > two.height]).toStrictEqual([48, 76, true])
    })
  })
}
