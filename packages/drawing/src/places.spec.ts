import { describe, expect, it } from '@gjsify/unit'

import { drawing, type Place } from './drawing.ts'
import { pictureOf } from './picture.ts'
import { boxPlaces, ellipsePlaces, lineBetween, mirroredPlaces, sameColourAround } from './places.ts'

/** The places as rows, so that one sees the shape. */
function seen(places: readonly Place[], width: number, height: number): string[] {
  const rows = Array.from({ length: height }, () => new Array<string>(width).fill('.'))
  for (const { row, column } of places) rows[row][column] = '#'
  return rows.map((row) => row.join(''))
}
const at = (row: number, column: number): Place => ({ row, column })

/** As `ImageDraw.ellipse` of Pillow 12.3 draws it. */
const PILLOW_9X4 = ['..#####..', '#########', '#########', '..#####..']

export default async () => {
  await describe('places', async () => {
    await it('draws a line from pixel to pixel, both in it', async () => {
      expect(seen(lineBetween(at(0, 0), at(2, 6)), 7, 3)).toStrictEqual(['##.....', '..###..', '.....##'])
      expect(seen(lineBetween(at(4, 0), at(0, 1)), 2, 5)).toStrictEqual(['.#', '.#', '.#', '#.', '#.'])
      expect(lineBetween(at(3, 3), at(3, 1))).toStrictEqual([at(3, 3), at(3, 2), at(3, 1)])
      expect(lineBetween(at(-2, 5), at(-2, 5))).toStrictEqual([at(-2, 5)])
    })

    await it('leaves no gap in a line, whichever way it goes', async () => {
      for (let row = -5; row <= 5; row++) {
        for (let column = -5; column <= 5; column++) {
          const line = lineBetween(at(0, 0), at(row, column))
          expect(line.length).toBe(Math.max(Math.abs(row), Math.abs(column)) + 1)
          expect(line.at(-1)).toStrictEqual(at(row, column))
          const steps = line.slice(1).map((next, i) => [next.row - line[i].row, next.column - line[i].column])
          expect(steps.every((step) => step.every((by) => Math.abs(by) <= 1))).toBe(true)
        }
      }
    })

    await it('draws a box, full or its outline', async () => {
      const area = { row: 1, column: 1, width: 4, height: 3 }
      expect(seen(boxPlaces(area, 'outline'), 6, 4)).toStrictEqual(['......', '.####.', '.#..#.', '.####.'])
      expect(boxPlaces(area).length).toBe(12)
    })

    await it('draws a circle and an ellipse', async () => {
      const circle = { row: 0, column: 0, width: 8, height: 8 }
      const rim = ['..####..', '.#....#.', '#......#', '#......#', '#......#', '#......#', '.#....#.', '..####..']
      expect(seen(ellipsePlaces(circle, 'outline'), 8, 8)).toStrictEqual(rim)
      const full = ['..####..', '.######.', '########', '########', '########', '########', '.######.', '..####..']
      expect(seen(ellipsePlaces(circle), 8, 8)).toStrictEqual(full)
      const flat = { row: 0, column: 1, width: 9, height: 4 }
      expect(seen(ellipsePlaces(flat), 10, 4)).toStrictEqual(PILLOW_9X4.map((row) => `.${row}`))
    })

    await it('draws an ellipse of any size: its outline is closed and is the edge of the full one', async () => {
      for (let width = 1; width <= 12; width++) {
        for (let height = 1; height <= 12; height++) {
          const area = { row: 1, column: 1, width, height }
          const [full, outline] = [ellipsePlaces(area), ellipsePlaces(area, 'outline')]
          expect(new Set(full.map(({ row }) => row)).size).toBe(height)
          expect(new Set(full.map(({ column }) => column)).size).toBe(width)
          // Whoever pours colour around the outline gets everywhere but into the ellipse.
          const page = pictureOf(drawing(seen(outline, width + 2, height + 2), { '#': '#000000' }))
          expect(sameColourAround(page, at(0, 0)).length).toBe((width + 2) * (height + 2) - full.length)
        }
      }
      expect(ellipsePlaces({ row: 0, column: 0, width: 0, height: 5 })).toStrictEqual([])
    })

    await it('finds what hangs together in one colour, not over a corner', async () => {
      const picture = pictureOf(drawing(['aab.', 'babb', '.b.a'], { a: '#b32a45', b: '#5a8ad6' }))
      expect(seen(sameColourAround(picture, at(0, 0)), 4, 3)).toStrictEqual(['##..', '.#..', '....'])
      expect(seen(sameColourAround(picture, at(0, 2)), 4, 3)).toStrictEqual(['..#.', '..##', '....'])
      expect(seen(sameColourAround(picture, at(2, 2)), 4, 3)).toStrictEqual(['....', '....', '..#.'])
      expect(sameColourAround(picture, at(3, 0))).toStrictEqual([])
    })

    await it('mirrors places in a picture', async () => {
      const size = { width: 5, height: 3 }
      expect(mirroredPlaces([at(0, 1)], size)).toStrictEqual([at(0, 3)])
      expect(mirroredPlaces([at(0, 1)], size, 'upside-down')).toStrictEqual([at(2, 1)])
    })
  })
}
