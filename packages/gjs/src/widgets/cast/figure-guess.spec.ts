import { describe, expect, it } from '@gjsify/unit'
import { REQUIRED_ROLES } from '@pixelrpg/engine'

import link from '../../../../../games/zelda-like/spritesets/link.json' with { type: 'json' }
import { FIGURE_ORDERS, type FigureGuess, FigureLayout, figureRoles, guessFigure } from './figure-guess.ts'
import { CLEAR, type Colour, figureSheet, paintPicture, shippedPicture, tileSheet } from './sheet-pictures.test-data.ts'
import type { SheetPicture } from './sheet-profile.ts'

const GREEN: Colour = [0, 200, 0, 255]

const best = (picture: SheetPicture): FigureGuess => guessFigure(picture)[0]
const summary = ({ layout, slicing, sure }: FigureGuess) =>
  `${layout} ${slicing.spriteWidth}x${slicing.spriteHeight}${sure ? '' : ' unsure'}`

export default async () => {
  await describe('guessFigure', async () => {
    await it('reads the shipped figures', async () => {
      for (const path of ['blank-starter/spritesets/scientist', 'zelda-like/spritesets/link']) {
        expect(summary(best(shippedPicture(`${path}.png`)))).toBe('row-of-twenty 16x32')
      }
    })

    await it('gives a shipped figure the pictures its own file names', async () => {
      const { roles } = best(shippedPicture('zelda-like/spritesets/link.png'))
      const authored = link.characterAnimations.map(({ id, frames }) => [id, frames.map(({ spriteId }) => spriteId)])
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
      const forest = shippedPicture('zelda-like/spritesets/kokiri-forest.png')
      for (const picture of [flat, empty, tiles, forest]) expect(best(picture).sure).toBe(false)
    })

    await it('falls back to one standing figure and never throws', async () => {
      expect(summary(best(paintPicture(1, 1, () => GREEN)))).toBe('single 1x1 unsure')
      expect(summary(best(paintPicture(0, 0, () => CLEAR)))).toBe('single 1x1 unsure')
      expect(summary(best(figureSheet(5, 4, 32, 32)))).toBe('single 160x128 unsure')
    })
  })

  await describe('figureRoles', async () => {
    await it('fills all eight roles from inside the sheet, in every order', async () => {
      const cells = {
        'four-rows-of-three': 12,
        'four-rows-of-four': 16,
        'row-of-twenty': 20,
        'row-of-four': 4,
        single: 1,
      }
      for (const layout of Object.values(FigureLayout)) {
        for (const order of FIGURE_ORDERS) {
          const roles = figureRoles(layout, order)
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
