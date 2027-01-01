import { describe, expect, it } from '@gjsify/unit'

import { type HandPoint, shapeMeant } from './shape-meant.ts'
import { byHand, STROKES, type StrokeByHand } from './strokes-by-hand.fixture.ts'
import { Shape } from './shapes.ts'

/** How large a pixel of the picture is on the screen, from a picture of many tiles to one that is near. */
const DOTS = [8, 12, 20]
const HANDS = [0, 1, 2, 3]

const inPicture = (points: readonly HandPoint[], dot: number) => points.map(({ x, y }) => ({ x: x / dot, y: y / dot }))

/** What this stroke becomes in each hand, on each size. */
const seen = ({ way }: StrokeByHand) =>
  DOTS.flatMap((dot) => HANDS.map((hand) => shapeMeant(inPicture(byHand(way, hand), dot), dot)?.shape ?? null))

export default async () => {
  await describe('what a rough stroke looks like', async () => {
    await it('leaves alone whatever is no line, box or circle, in every hand', async () => {
      const wrong = STROKES.filter(({ meant }) => !meant).flatMap((stroke) => {
        const found = seen(stroke).filter((shape) => shape !== null)
        return found.length > 0 ? [`${stroke.name}: ${found.join(', ')}`] : []
      })
      expect(wrong).toStrictEqual([])
    })

    await it('finds the good ones in nearly every hand, and never takes one for another', async () => {
      const good = STROKES.filter(({ meant }) => meant)
      const all = good.flatMap((stroke) => seen(stroke).map((shape) => [stroke.meant, shape]))
      expect(all.filter(([meant, shape]) => shape && shape !== meant)).toStrictEqual([])
      // Some of them are too small for a large pixel, and rightly stay.
      expect(all.filter(([meant, shape]) => shape === meant).length > 0.85 * all.length).toBe(true)
    })

    await it('makes a line that is hardly aslant straight, and two sides that are nearly equal the same', async () => {
      const line = shapeMeant(
        inPicture(
          byHand(
            [
              [20, 100],
              [150, 102],
              [280, 104],
            ],
            0,
          ),
          10,
        ),
        10,
      )
      expect([line?.shape, line?.from.row === line?.to.row]).toStrictEqual([Shape.Line, true])
      const round = STROKES.find(({ name }) => name === 'a circle')
      const circle = shapeMeant(inPicture(byHand(round?.way ?? [], 0), 10), 10)
      const [from, to] = [circle?.from ?? { row: 0, column: 0 }, circle?.to ?? { row: 0, column: 1 }]
      expect(to.row - from.row).toBe(to.column - from.column)
    })

    await it('says nothing of a stroke that is clean already, so one can rest at a corner', async () => {
      const way = (rowOf: (x: number) => number) => Array.from({ length: 12 }, (_, x) => ({ x: x + 0.5, y: rowOf(x) }))
      expect(
        shapeMeant(
          way(() => 3.9),
          20,
        ),
      ).toBe(null)
      // The same hand, but it slipped into the next row for a moment.
      expect(
        shapeMeant(
          way((x) => (x === 4 ? 4.1 : 3.9)),
          20,
        )?.shape,
      ).toBe(Shape.Line)
    })

    await it('wants a stroke to be long on the screen and in the picture', async () => {
      const line = (dots: number) => [
        { x: 0.5, y: 0.5 },
        { x: dots / 2, y: 1.2 },
        { x: dots, y: 0.8 },
      ]
      expect(shapeMeant(line(5), 40)).toBe(null)
      expect(shapeMeant(line(12), 2)).toBe(null)
      expect(shapeMeant([], 10)).toBe(null)
      expect(shapeMeant([{ x: 1, y: 1 }], 10)).toBe(null)
    })
  })
}
