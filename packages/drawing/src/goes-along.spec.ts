import { describe, expect, it } from '@gjsify/unit'

import { type ChangedPixel, withChange } from './change.ts'
import { drawing } from './drawing.ts'
import { type Along, alongBetween, changeAlong } from './goes-along.ts'
import { colourAt, type Picture, pictureOf } from './picture.ts'
import { mirrored } from './turns.ts'
import { walkingPictures } from './walk.ts'

const COLOURS = { h: '#6b3f2a', s: '#d99a68', e: '#201020', b: '#3a6fb0', y: '#ffcc33' }
const [RED, GREEN, HAIR, SHIRT, TROUSERS] = ['#d2504f', '#3f9b4f', COLOURS.h, COLOURS.y, COLOURS.b]
/** Looks to the left, hair behind. Two rows of eight are legs. */
const ROWS = [
  '........',
  '........',
  '..hhhh..',
  '.hhhhhh.',
  '.ssshhh.',
  '.esshhh.',
  '..yyyy..',
  '..yysy..',
  '..bbbb..',
  '..b..b..',
]
const figure = drawing(ROWS, COLOURS)
const [stand, step] = walkingPictures(figure, 'left', 2).map(pictureOf)

const linkOf = (standing: Picture, other: Picture, isMirrored = false): Along => {
  const along = alongBetween(standing, other, isMirrored)
  if (!along) throw new Error('nothing goes along')
  return along
}
const cellsIn = (other: Picture, isMirrored: boolean, cells: ChangedPixel[]) =>
  changeAlong({ cells }, linkOf(stand, other, isMirrored), stand, other)

export default async () => {
  await describe('what goes along from a standing figure', async () => {
    await it('finds the figure a pixel higher in a step', async () => {
      expect(linkOf(stand, step)).toStrictEqual({ isMirrored: false, right: 0, down: -1, legs: 8 })
    })

    await it('brings a band in the hair and a feather above it into the step', async () => {
      const { change, isCut } = cellsIn(step, false, [
        [3, 3, RED],
        [4, 1, RED],
      ])
      expect(change.cells).toStrictEqual([
        [3, 2, RED],
        [4, 0, RED],
      ])
      expect(isCut).toBe(false)
    })

    await it('takes away in the step what is wiped', async () => {
      expect(cellsIn(step, false, [[1, 3, null]]).change.cells).toStrictEqual([[1, 2, null]])
    })

    await it('leaves alone what somebody drew in the step by hand', async () => {
      const byHand = withChange(step, { cells: [[3, 2, GREEN]] })
      const { change } = changeAlong(
        {
          cells: [
            [3, 3, RED],
            [4, 3, RED],
          ],
        },
        linkOf(stand, step),
        stand,
        byHand,
      )
      expect(change.cells).toStrictEqual([[4, 2, RED]])
    })

    await it('says when the step has no room for it', async () => {
      const { change, isCut } = cellsIn(step, false, [
        [4, 0, RED],
        [4, 1, RED],
      ])
      expect([change.cells, isCut]).toStrictEqual([[[4, 0, RED]], true])
      // Nothing was there before, so nothing is missing.
      expect(cellsIn(step, false, [[4, 0, null]]).isCut).toBe(false)
    })

    await it('gives trousers another colour, but hangs nothing new beside the legs', async () => {
      const { cells } = cellsIn(step, false, [
        [2, 8, GREEN],
        [0, 8, GREEN],
      ]).change
      expect(cells).toStrictEqual([[2, 7, GREEN]])
    })

    await it('goes over to the other side, legs and all', async () => {
      const right = pictureOf(mirrored(figure))
      expect(linkOf(stand, right, true)).toStrictEqual({ isMirrored: true, right: 0, down: 0, legs: 10 })
      const { cells } = cellsIn(right, true, [
        [1, 4, RED],
        [0, 9, RED],
      ]).change
      expect(cells).toStrictEqual([
        [6, 4, RED],
        [7, 9, RED],
      ])
    })

    await it('finds a step of the other side', async () => {
      const step = pictureOf(mirrored(walkingPictures(figure, 'left', 2)[1]))
      expect(linkOf(stand, step, true)).toStrictEqual({ isMirrored: true, right: 0, down: -1, legs: 8 })
      expect(cellsIn(step, true, [[2, 6, RED]]).change.cells).toStrictEqual([[5, 5, RED]])
    })

    await it('says nothing goes along into somebody else, or into an empty picture', async () => {
      const other = pictureOf(
        drawing(
          ROWS.map((row) => row.replace(/[hs]/g, 'y')),
          COLOURS,
        ),
      )
      const empty = { ...stand, data: new Uint8Array(stand.data.length) }
      expect(alongBetween(stand, other)).toBe(null)
      expect(alongBetween(stand, empty)).toBe(null)
      expect(alongBetween(empty, stand)).toBe(null)
      expect(alongBetween(empty, empty)).toBe(null)
    })

    await it('still goes along after many strokes', async () => {
      let [one, other] = [stand, step]
      const along = linkOf(stand, step)
      const colours = [RED, GREEN, null, HAIR, SHIRT]
      for (const colour of colours) {
        const change = { cells: [2, 3, 4, 5].map((x): ChangedPixel => [x, 3, colour]) }
        const { change: there } = changeAlong(change, along, one, other)
        one = withChange(one, change)
        other = withChange(other, there)
        expect([2, 3, 4, 5].map((x) => colourAt(other, x, 2))).toStrictEqual([colour, colour, colour, colour])
      }
      expect(colourAt(other, 2, 7)).toBe(TROUSERS)
    })
  })
}
