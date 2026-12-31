import { describe, expect, it } from '@gjsify/unit'

import { clearDrawing, drawing } from './drawing.ts'
import { withRows } from './edits.ts'
import { enlarged } from './enlarged.ts'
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
}
