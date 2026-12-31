import { describe, expect, it } from '@gjsify/unit'

import type { Place } from './drawing.ts'
import { emptyPicture } from './montage.ts'
import { Shape, shapePlaces, type ShapeWay } from './shapes.ts'
import { placesOf } from './shape-words.ts'

const paper = emptyPicture({ width: 7, height: 5 })
const at = (row: number, column: number) => ({ row, column })

function seen(shape: Shape, from: Place, to: Place, way?: ShapeWay): string[] {
  const places = shapePlaces(shape, paper, { from, to }, way)
  const rows = Array.from({ length: paper.height }, () => Array<string>(paper.width).fill('.'))
  for (const { row, column } of places) if (rows[row]?.[column]) rows[row][column] = '#'
  return rows.map((row) => row.join(''))
}

export default async () => {
  await describe('a shape from one point to another', async () => {
    await it('is the same whichever corner the hand began in', async () => {
      const box = ['.......', '.####..', '.#..#..', '.####..', '.......']
      expect(seen(Shape.Box, at(1, 1), at(3, 4))).toStrictEqual(box)
      expect(seen(Shape.Box, at(3, 4), at(1, 1))).toStrictEqual(box)
      expect(seen(Shape.FullBox, at(1, 4), at(3, 1))[2]).toBe('.####..')
    })

    await it('is the one the assistant writes in words', async () => {
      const key = (places: readonly Place[]) => places.map(({ row, column }) => `${row},${column}`).sort()
      const move = { from: at(0, 1), to: at(4, 5) }
      for (const [shape, words] of [
        [Shape.Circle, 'oval outline row 0-4 column 1-5'],
        [Shape.FullCircle, 'oval row 0-4 column 1-5'],
        [Shape.Line, 'line row 0 column 1 to row 4 column 5'],
      ] as const) {
        expect(key(shapePlaces(shape, paper, move))).toStrictEqual(key(placesOf(words)))
      }
    })

    await it('has equal sides when it is even, on the side the hand went to', async () => {
      expect(seen(Shape.Box, at(4, 4), at(3, 2), { isEven: true })).toStrictEqual([
        '.......',
        '.......',
        '..###..',
        '..#.#..',
        '..###..',
      ])
    })

    await it('goes straight or aslant as an even line, whichever is nearer', async () => {
      const line = (row: number, column: number) => seen(Shape.Line, at(0, 0), at(row, column), { isEven: true })
      expect(line(1, 5)[0]).toBe('######.')
      expect(line(3, 4)).toStrictEqual(['#......', '.#.....', '..#....', '...#...', '....#..'])
      expect(
        line(4, 1)
          .map((row) => row[0])
          .join(''),
      ).toBe('#####')
    })

    await it('stands on both sides with the mirror', async () => {
      const both = seen(Shape.Line, at(0, 0), at(2, 2), { isMirrored: true })
      expect(both).toStrictEqual(['#.....#', '.#...#.', '..#.#..', '.......', '.......'])
    })

    await it('is a dot where the hand does not move', async () => {
      for (const shape of Object.values(Shape)) {
        expect(shapePlaces(shape, paper, { from: at(2, 2), to: at(2, 2) })).toStrictEqual([at(2, 2)])
      }
    })
  })
}
