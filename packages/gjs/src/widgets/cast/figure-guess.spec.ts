import { describe, expect, it } from '@gjsify/unit'
import { REQUIRED_ROLES } from '@pixelrpg/engine'

import scientist from '../../../../../games/blank-starter/spritesets/scientist.json' with { type: 'json' }
import { FIGURE_ORDERS, type FigureGuess, FigureLayout, figureRoles, guessFigure } from './figure-guess.ts'
import {
  CLEAR,
  type Colour,
  figureSheet,
  paintPicture,
  shippedPicture,
  tileSheet,
  withGaps,
} from './sheet-pictures.test-data.ts'
import type { SheetPicture } from './sheet-profile.ts'

const GREEN: Colour = [0, 200, 0, 255]

const SCIENTIST = 'blank-starter/spritesets/scientist.png'
const rowsOfTwenty = () => [shippedPicture(SCIENTIST), figureSheet(20, 1, 16, 32)]

const best = (picture: SheetPicture): FigureGuess => guessFigure(picture)[0]
const summary = ({ layout, slicing, sure }: FigureGuess) =>
  `${layout} ${slicing.spriteWidth}x${slicing.spriteHeight}${sure ? '' : ' unsure'}`

export default async () => {
  await describe('guessFigure', async () => {
    await it('reads a row of twenty: the shipped figure and a painted one', async () => {
      for (const picture of rowsOfTwenty()) expect(summary(best(picture))).toBe('row-of-twenty 16x32')
    })

    await it('gives a shipped figure the pictures its own file names', async () => {
      const { roles } = best(shippedPicture(SCIENTIST))
      const authored = scientist.characterAnimations.map(({ id, frames }) => [
        id,
        frames.map(({ spriteId }) => spriteId),
      ])
      expect(roles).toStrictEqual(Object.fromEntries(authored))
    })

    await it('tells three pictures a row from four, on a clear or coloured ground', async () => {
      for (const ground of [CLEAR, GREEN]) {
        // Both are 96 x 128, so the size alone cannot tell.
        expect(summary(best(figureSheet(3, 4, 32, 32, ground)))).toBe('four-rows-of-three 32x32')
        expect(summary(best(figureSheet(4, 4, 24, 32, ground)))).toBe('four-rows-of-four 24x32')
      }
    })

    await it('stands on the middle picture of three and steps back through it', async () => {
      const { roles } = best(figureSheet(3, 4, 32, 32))
      expect([roles['idle-down'], roles['walk-down']]).toStrictEqual([[1], [0, 1, 2, 1]])
      expect([roles['idle-up'], roles['walk-up']]).toStrictEqual([[10], [9, 10, 11, 10]])
    })

    await it('is unsure about four pictures in a row, which may be steps or directions', async () => {
      const guess = best(figureSheet(4, 1, 16, 32))
      expect(summary(guess)).toBe('row-of-four 16x32 unsure')
      expect(guess.roles['walk-left']).toStrictEqual([0, 1, 2, 3])
    })

    await it('is unsure when a cell would hold two figures', async () => {
      expect(best(figureSheet(8, 4, 16, 32)).sure).toBe(false)
      expect(best(figureSheet(4, 8, 32, 16)).sure).toBe(false)
    })

    await it('is unsure when the cuts go through the figures or a cell is empty', async () => {
      expect(best(figureSheet(10, 1, 32, 32)).sure).toBe(false)
      const { data, width, height } = figureSheet(4, 4, 32, 32)
      const holed = paintPicture(width, height, (x, y) => {
        const at = (y * width + x) * 4
        return x >= 96 && y >= 96 ? CLEAR : [data[at], data[at + 1], data[at + 2], data[at + 3]]
      })
      expect(best(holed).sure).toBe(false)
    })

    await it('is unsure about tiles, a flat picture and an empty one', async () => {
      const flat = paintPicture(128, 128, () => GREEN)
      const empty = paintPicture(128, 128, () => CLEAR)
      const tiles = tileSheet({ size: 16, columns: 4, rows: 4 })
      const forest = shippedPicture('harvest/spritesets/forest.png')
      for (const picture of [flat, empty, tiles, forest]) expect(best(picture).sure).toBe(false)
    })

    await it('falls back to one standing figure and never throws', async () => {
      expect(summary(best(paintPicture(1, 1, () => GREEN)))).toBe('single 1x1 unsure')
      expect(summary(best(paintPicture(0, 0, () => CLEAR)))).toBe('single 1x1 unsure')
      expect(summary(best(figureSheet(5, 4, 32, 32)))).toBe('single 160x128 unsure')
    })
  })

  await describe('guessFigure: gaps and a border', async () => {
    const PINK: Colour = [255, 0, 255, 255]
    const WHITE: Colour = [255, 255, 255, 255]
    const cut = (guess: FigureGuess) =>
      `${summary(guess)} +${guess.slicing.spacing}m${guess.slicing.margin} ${guess.columns}x${guess.rows}`

    await it('finds see-through gaps and borders', async () => {
      const sheet = figureSheet(4, 4, 16, 16)
      for (const [spacing, margin] of [
        [1, 0],
        [1, 1],
        [2, 2],
        [2, 0],
        [0, 1],
      ]) {
        const name = 'four-rows-of-four 16x16'
        expect(cut(best(withGaps(sheet, 16, 16, { spacing, margin })))).toBe(`${name} +${spacing}m${margin} 4x4`)
      }
    })

    await it('finds gaps in one flat colour, on a clear or a white ground', async () => {
      for (const ground of [CLEAR, WHITE]) {
        for (const [spacing, margin] of [
          [1, 0],
          [2, 2],
        ]) {
          const three = withGaps(figureSheet(3, 4, 32, 48, ground), 32, 48, { spacing, margin, gutter: PINK })
          expect(cut(best(three))).toBe(`four-rows-of-three 32x48 +${spacing}m${margin} 3x4`)
        }
      }
    })

    await it('finds them in a row of twenty: the shipped figure and a painted one', async () => {
      for (const picture of rowsOfTwenty()) {
        for (const gutter of [CLEAR, PINK]) {
          for (const [spacing, margin] of [
            [1, 0],
            [2, 2],
          ]) {
            const gapped = withGaps(picture, 16, 32, { spacing, margin, gutter })
            expect(cut(best(gapped))).toBe(`row-of-twenty 16x32 +${spacing}m${margin} 20x1`)
          }
        }
      }
    })

    await it('prefers gaps that keep every figure in the middle over an odd size that lets them drift', async () => {
      // 4 px apart is 76 px: also four times 19.
      const guesses = guessFigure(withGaps(figureSheet(4, 4, 16, 16), 16, 16, { spacing: 4, margin: 0 }))
      expect(guesses.slice(0, 2).map(cut)).toStrictEqual([
        'four-rows-of-four 16x16 unsure +4m0 4x4',
        'four-rows-of-four 19x19 unsure +0m0 4x4',
      ])
    })

    await it('offers no second cut of the same grid when it is sure', async () => {
      // 18 px in a border of 1 px is 16 px, 2 px apart, in a border of 2 px.
      const guesses = guessFigure(withGaps(figureSheet(4, 4, 16, 16), 16, 16, { spacing: 2, margin: 2, gutter: PINK }))
      expect(guesses.map(cut)).toStrictEqual(['four-rows-of-four 16x16 +2m2 4x4', 'single 74x74 unsure +0m0 1x1'])
    })

    await it('offers an odd size too, but is not sure of it', async () => {
      const guess = best(withGaps(figureSheet(4, 4, 20, 20), 20, 20, { spacing: 1, margin: 0 }))
      expect(cut(guess)).toBe('four-rows-of-four 20x20 unsure +1m0 4x4')
    })

    await it('sees no gaps in a flat picture, tiles or a figure cut without them', async () => {
      const flat = paintPicture(67, 67, () => GREEN)
      const tiles = tileSheet({ size: 16, columns: 4, rows: 4, rest: 3 })
      for (const picture of [flat, tiles, figureSheet(4, 4, 18, 18), figureSheet(4, 4, 16, 16)]) {
        const [{ slicing }] = guessFigure(picture)
        expect([slicing.spacing, slicing.margin]).toStrictEqual([0, 0])
      }
    })
  })

  await describe('figureRoles', async () => {
    await it('fills all eight roles from inside the sheet, in every order', async () => {
      const cells = {
        'four-rows-of-three': 12,
        'four-rows-of-four': 16,
        'row-of-twenty': 20,
        'row-of-four': 4,
        'few-in-row': 2,
        single: 1,
      }
      for (const layout of Object.values(FigureLayout)) {
        for (const order of FIGURE_ORDERS) {
          const roles = figureRoles(layout, order, layout === FigureLayout.FewInRow ? 2 : 1)
          const outside = REQUIRED_ROLES.filter(
            (role) => roles[role].length === 0 || roles[role].some((cell) => cell < 0 || cell >= cells[layout]),
          )
          expect(outside).toStrictEqual([])
        }
      }
    })

    await it('moves the rows with the order', async () => {
      const roles = figureRoles(FigureLayout.FourRowsOfFour, ['up', 'left', 'down', 'right'])
      expect([roles['idle-up'], roles['idle-down']]).toStrictEqual([[0], [8]])
    })
  })
}
