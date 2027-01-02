import { describe, expect, it } from '@gjsify/unit'
import { colourAt, type Picture, pictureOf } from '@pixelrpg/drawing'

import { PieceOfGround } from './piece-of-ground.ts'

const tile = (colour: string): Picture =>
  pictureOf({ rows: Array<string>(16).fill('a'.repeat(16)), colours: { a: colour } })
const [WATER, SAND] = [tile('#3a78c8'), tile('#d8b070')]

export default async () => {
  await describe('a piece of a ground on a card', async () => {
    const pond = () => new PieceOfGround([SAND, SAND, WATER, null], 2)

    await it('is its pictures side by side, with nothing where the brush has none', async () => {
      const { picture } = pond()
      const corners = [
        [0, 0],
        [16, 0],
        [0, 16],
        [16, 16],
      ].map(([x, y]) => colourAt(picture, x, y))
      expect([picture.width, picture.height, corners]).toStrictEqual([32, 32, ['#d8b070', '#d8b070', '#3a78c8', null]])
    })

    await it('flows where there is water and nowhere else', async () => {
      const piece = pond()
      const moments = piece.moments('flows', 'usual')
      expect(moments.length > 1).toBe(true)
      const isOther = ({ picture }: { picture: Picture }, left: number, top: number) =>
        Array.from({ length: 256 }, (_, at) => [left + (at % 16), top + Math.floor(at / 16)]).some(
          ([x, y]) => colourAt(picture, x, y) !== colourAt(piece.picture, x, y),
        )
      const moved = [
        [0, 0],
        [16, 0],
        [0, 16],
        [16, 16],
      ].map(([x, y]) => moments.some((moment) => isOther(moment, x, y)))
      expect(moved).toStrictEqual([false, false, true, false])
      expect(piece.moments('flows', 'usual')).toBe(moments)
    })

    await it('has no steps where nothing in it can move like that', async () => {
      expect(new PieceOfGround([SAND, SAND], 2).moments('flows', 'usual')).toStrictEqual([])
      // It may be lava where somebody drew it.
      expect(new PieceOfGround([SAND, SAND], 2, true).moments('flows', 'usual').length > 1).toBe(true)
    })
  })
}
