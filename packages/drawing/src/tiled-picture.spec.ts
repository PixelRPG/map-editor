import { describe, expect, it } from '@gjsify/unit'

import { changeBetween, type ChangedPixel, withChange } from './change.ts'
import { drawingOf, pictureOf } from './picture.ts'
import { changesByTile, joinedPicture, tilesOfPicture } from './tiled-picture.ts'

const COLOURS = { a: '#aa0000', b: '#0000bb' }
const tile = (...rows: string[]) => pictureOf({ rows, colours: COLOURS })
const letters = (picture: ReturnType<typeof tile>) => drawingOf(picture, COLOURS).rows

export default async () => {
  await describe('a picture of several tiles', async () => {
    const tiles = [tile('aa.', '...'), tile('..b', 'b..'), tile('.a.', '.a.'), tile('bbb', '...')]

    await it('is put together row by row', async () => {
      expect(letters(joinedPicture(tiles, 2))).toStrictEqual(['aa...b', '...b..', '.a.bbb', '.a....'])
      expect(tilesOfPicture(joinedPicture(tiles, 2), tiles[0]).map(letters)).toStrictEqual(tiles.map(letters))
      expect(letters(joinedPicture(tiles.slice(0, 2), 1))).toStrictEqual(['aa.', '...', '..b', 'b..'])
    })

    await it('is made of tiles that are windows into a wider sheet', async () => {
      const sheet = tile('aab', 'bba')
      const cut = (column: number) => ({ data: sheet.data.subarray(column * 4), width: 1, height: 2, stride: 12 })
      expect(letters(joinedPicture([cut(2), cut(0)], 2))).toStrictEqual(['ba', 'ab'])
    })

    await it('has changes that are those of its tiles', async () => {
      const whole = joinedPicture(tiles, 2)
      const cells: ChangedPixel[] = [
        [2, 1, COLOURS.a],
        [3, 1, COLOURS.a],
        [3, 2, null],
      ]
      const changes = changesByTile({ cells }, 2, tiles[0])
      expect([...changes.keys()]).toStrictEqual([0, 1, 3])
      const changed = tiles.map((one, at) => withChange(one, changes.get(at) ?? { cells: [] }))
      const together = joinedPicture(changed, 2)
      expect(changeBetween(withChange(whole, { cells }), together)).toStrictEqual({ cells: [] })
      expect(letters(together)).toStrictEqual(['aa...b', '..aa..', '.a..bb', '.a....'])
    })
  })
}
