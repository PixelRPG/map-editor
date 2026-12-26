import { describe, expect, it } from '@gjsify/unit'

import { TileStroke } from './tile-stroke.ts'

/** Four tiles in a row, each 10 px wide and 10 high. */
const tileAt = (x: number, y: number) => (x < 0 || x >= 40 || y < 0 || y >= 10 ? null : Math.floor(x / 10))

export default async () => {
  await describe('a stroke over tiles', async () => {
    await it('begins with the tile under the press', async () => {
      expect(new TileStroke({ x: 12, y: 5 }, tileAt).tiles).toStrictEqual([1])
    })

    await it('has every tile on the way of a quick drag, each once', async () => {
      const stroke = new TileStroke({ x: 2, y: 5 }, tileAt)
      stroke.moveBy(36, 0)
      stroke.moveBy(0, 0)
      expect(stroke.tiles).toStrictEqual([0, 1, 2, 3])
    })

    await it('has only what it came over when it leaves the sheet, or begins beside it', async () => {
      const stroke = new TileStroke({ x: -4, y: 5 }, tileAt)
      expect(stroke.tiles).toStrictEqual([])
      stroke.moveBy(16, 0)
      stroke.moveBy(16, 40)
      expect(stroke.tiles).toStrictEqual([0, 1])
    })
  })
}
