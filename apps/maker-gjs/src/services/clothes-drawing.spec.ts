/** What becomes of the pictures somebody draws of clothes: a sheet for one figure, seen from three sides. */

import { colourAt, drawingOf, type Picture, pictureOf } from '@pixelrpg/drawing'
import { SpriteSetFormat, type SpriteSetData } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

import { CLOTHES_SIDES, clothesSheet, sidesAfter, sidesInPlace, standingCell } from './clothes-drawing.ts'

const COLOURS = { r: '#ff0000', g: '#00ff00', b: '#0000ff' } as const
const picture = (...rows: string[]): Picture => pictureOf({ rows, colours: COLOURS })
const rowsOf = (seen: Picture | undefined) => seen && drawingOf(seen, COLOURS).rows
const [FRONT, SIDE, CLEAR] = [picture('r.', 'rr'), picture('g.', '.g'), picture('..', '..')]
const FIGURE = { spriteWidth: 2, spriteHeight: 2, worldHeight: 1 }

export default async () => {
  await describe('clothes somebody drew', async () => {
    await it('become a sheet with one picture for each side, as large as the figure', async () => {
      const { data, image } = clothesSheet([FRONT, SIDE, FRONT], { id: 'hat', name: 'Hat', figure: FIGURE })
      expect(SpriteSetFormat.validate({ ...data, image: { id: 'hat', path: 'hat.png', type: 'image' } })).toBe(true)
      expect([data.kind, data.spriteWidth, data.spriteHeight, data.worldHeight]).toStrictEqual(['clothes', 2, 2, 1])
      expect([image.width, image.height]).toStrictEqual([6, 2])
      expect(CLOTHES_SIDES.map((side) => rowsOf(standingCell(data, image, side)))).toStrictEqual([
        ['r.', 'rr'],
        ['g.', '.g'],
        ['r.', 'rr'],
      ])
      // The side nobody draws.
      expect(rowsOf(standingCell(data, image, 'right'))).toStrictEqual(['.g', 'g.'])
    })

    await it('have no role for a side nobody drew', async () => {
      const { data, image } = clothesSheet([FRONT, null, null], { id: 'hat', name: 'Hat', figure: FIGURE })
      expect(data.characterAnimations?.map(({ id }) => id)).toStrictEqual(['idle-down'])
      expect(standingCell(data, image, 'up')).toBe(undefined)
    })

    await it('are cut out of any sheet, also one with a margin and rows longer than they look', async () => {
      const pixels = new Uint8Array(4 * 8 * 4)
      // Picture 1 begins at 4, 1: one px of margin and one between two.
      pixels.set([255, 0, 0, 255], (1 * 8 + 4) * 4)
      const image: Picture = { data: pixels, width: 7, height: 4, stride: 8 * 4 }
      const data = {
        ...FIGURE,
        margin: 1,
        spacing: 1,
        sprites: [
          { id: 0, col: 0, row: 0 },
          { id: 1, col: 1, row: 0 },
        ],
        characterAnimations: [{ id: 'idle-down', frames: [{ spriteId: 1, duration: 100 }] }],
      } as unknown as SpriteSetData
      const cell = standingCell(data, image, 'down')
      expect(cell && colourAt(cell, 0, 0)).toBe('#ff0000')
      expect(cell && colourAt(cell, 1, 0)).toBe(null)
    })

    await it('are drawn on where they are, where each side has a place of its own', async () => {
      const { data } = clothesSheet([FRONT, null, null], { id: 'hat', name: 'Hat', figure: FIGURE })
      const withRoles = (...roles: [string, number, boolean?][]): SpriteSetData => ({
        ...data,
        characterAnimations: roles.map(([id, spriteId, mirrored]) => ({
          id,
          frames: [{ spriteId, duration: 100, ...(mirrored && { mirrored }) }],
        })),
      })
      expect(sidesInPlace(data)).toStrictEqual([0, 1, 2])
      expect(sidesInPlace(withRoles(['idle-down', 2], ['idle-left', 0], ['idle-up', 1]))).toStrictEqual([2, 0, 1])
      // The same picture from two sides, one shown in a mirror, and no free place for the back.
      expect(sidesInPlace(withRoles(['idle-down', 0], ['idle-left', 1], ['idle-up', 0]))).toBe(null)
      expect(sidesInPlace(withRoles(['idle-down', 0], ['idle-left', 1, true]))).toBe(null)
      expect(sidesInPlace(withRoles(['idle-down', 2], ['idle-left', 1]))).toBe(null)
      expect(sidesInPlace({ ...data, sprites: data.sprites.slice(0, 1) })).toBe(null)
    })

    await it('keep a side that was left alone, and lose one that was wiped', async () => {
      expect(sidesAfter([null, SIDE, CLEAR], [FRONT, undefined, FRONT])).toStrictEqual([FRONT, SIDE, null])
      expect(sidesAfter([CLEAR, null, null], [FRONT, undefined, undefined])).toBe(null)
    })
  })
}
