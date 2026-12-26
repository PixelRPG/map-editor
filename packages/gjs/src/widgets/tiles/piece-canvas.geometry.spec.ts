/** Where the picture, the hero and the line are when somebody says how much of a tree is above the hero. */

import { describe, expect, it } from '@gjsify/unit'

import {
  aboveAt,
  PHONE_PIECE_HEIGHT,
  PIECE_HEIGHT,
  PIECE_WIDTH,
  type PieceLayout,
  placePiece,
} from './piece-canvas.geometry.ts'

const tree = (more: Partial<PieceLayout> = {}): PieceLayout => ({
  columns: 2,
  rows: 4,
  tileWidth: 16,
  tileHeight: 16,
  above: 2,
  hero: { width: 14, height: 24 },
  ...more,
})

export default async () => {
  await describe('the picture somebody asks about', async () => {
    await it('has the hero stand on the last row above, half over the edge, and on the ground without any', async () => {
      const feet = (above: number) => {
        const { heroY, y, scale } = placePiece(tree({ above }))
        return (heroY - y) / scale + 24
      }
      expect([0, 1, 2, 3].map(feet)).toStrictEqual([64, 16, 32, 48])
      const { heroX, scale } = placePiece(tree())
      expect(heroX / scale).toBe(32 - 7)
    })

    await it('stays where it is while the line moves', async () => {
      const places = [0, 1, 2, 3].map((above) => {
        const { scale, x, y, width, height } = placePiece(tree({ above }))
        return [scale, x, y, width, height].join()
      })
      expect(new Set(places).size).toBe(1)
    })

    await it('fits, whatever it is: a house, a tile of 64, a drawing', async () => {
      for (const layout of [
        tree(),
        tree({ columns: 12, rows: 9 }),
        tree({ tileWidth: 400, tileHeight: 700, rows: 2 }),
      ]) {
        for (const room of [PIECE_HEIGHT, PHONE_PIECE_HEIGHT]) {
          const { width, height, scale } = placePiece(layout, room)
          expect(width <= PIECE_WIDTH + 1 && height <= room + 1).toBe(true)
          expect(scale > 0 && (scale < 1 || Number.isInteger(scale))).toBe(true)
        }
      }
    })

    await it('takes the line that is nearest, and leaves one row on the ground', async () => {
      const layout = tree()
      const placed = placePiece(layout)
      const at = (row: number) => aboveAt(placed.y + row * 16 * placed.scale, placed, layout)
      expect([-3, 0.4, 0.6, 2.2, 9].map(at)).toStrictEqual([0, 0, 1, 2, 3])
    })
  })
}
