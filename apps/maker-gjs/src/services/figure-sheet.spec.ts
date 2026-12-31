import { describe, expect, it } from '@gjsify/unit'
import { drawing, drawingOf, emptyPicture, figurePictures, partOf, pictureOf } from '@pixelrpg/drawing'

import { figureSheet } from './figure-sheet.ts'
import { FigureSide, figureWays } from './figure-ways.ts'

const COLOURS = { h: '#6b3f2a', s: '#d99a68', b: '#3a6fb0', y: '#ffcc33' }
const front = pictureOf(drawing(['..hhhh..', '..hssh..', '..ssss..', '..yyyb..', '..yyyb..', '..b..b..'], COLOURS))
const nothing = { standing: emptyPicture(front) }

export default async () => {
  await describe('the sheet of a figure somebody drew', async () => {
    const pictures = figurePictures({ down: { standing: front }, left: nothing, up: nothing }) ?? []
    const { picture, look } = figureSheet(pictures, 20)
    const read = (id: number) => partOf(picture, { row: 0, column: id * 8 }, { width: 8, height: 6 })

    await it('has its twelve pictures in one row, as large in the game as asked', async () => {
      const { kind, spriteWidth, spriteHeight, worldHeight, columns, rows, sprites } = look
      expect([kind, spriteWidth, spriteHeight, worldHeight, columns, rows]).toStrictEqual([
        'character',
        8,
        6,
        20,
        12,
        1,
      ])
      expect(sprites.map(({ id, col, row }) => `${id} ${col} ${row}`)).toStrictEqual(
        pictures.map((_picture, id) => `${id} ${id} 0`),
      )
      expect([picture.width, picture.height]).toStrictEqual([96, 6])
      expect(pictures.map((_picture, id) => drawingOf(read(id), COLOURS).rows)).toStrictEqual(
        pictures.map((one) => drawingOf(one, COLOURS).rows),
      )
      expect('worldHeight' in figureSheet(pictures).look).toBe(false)
    })

    await it('walks, and can be drawn on from three sides again', async () => {
      const ways = figureWays(look.characterAnimations ?? [], read)
      expect(ways.map(({ side, pictures: all }) => [side, ...all.map(({ spriteId }) => spriteId)])).toStrictEqual([
        [FigureSide.Front, 3, 4, 5],
        [FigureSide.Side, 6, 7, 8],
        [FigureSide.Back, 0, 1, 2],
      ])
      const walk = look.characterAnimations?.find(({ id }) => id === 'walk-down')
      expect(walk?.frames.map(({ spriteId }) => spriteId)).toStrictEqual([4, 3, 5, 3])
    })
  })
}
