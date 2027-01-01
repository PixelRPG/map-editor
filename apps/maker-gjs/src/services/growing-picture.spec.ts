/** A building that is made of one picture. */

import { describe, expect, it } from '@gjsify/unit'
import { pictureOf } from '@pixelrpg/drawing'
import { isSheetBuilding } from '@pixelrpg/engine'

import { buildingOfPicture, jumpsOfPlan, planOfPicture, tilesInSize } from './growing-picture.ts'

const SIZE = { columns: 3, rows: 2, above: 1 }

export default async () => {
  await describe('a picture that grows', async () => {
    await it('says which of its tiles lie where in the next size', async () => {
      const plan = planOfPicture(SIZE, { wider: [1], taller: [1] })
      expect(tilesInSize(plan, { wider: 0, taller: 0 }).cells).toStrictEqual([[0], [1], [2], [3], [4], [5]])
      const { columns, rows, cells } = tilesInSize(plan, { wider: 1, taller: 1 })
      expect([columns, rows, cells.flat()]).toStrictEqual([4, 3, [0, 1, 1, 2, 3, 4, 4, 5, 3, 4, 4, 5]])
    })

    await it('says where its edges jump then, across and down', async () => {
      const picture = pictureOf({ rows: ['aba', 'bab'], colours: { a: '#111111', b: '#222222' } })
      const plan = planOfPicture({ ...SIZE, above: 0 }, { wider: [0, 1], taller: [1] })
      const { columns, rows } = jumpsOfPlan(picture, plan)
      // The second of the two is beside the first again, as the third is in the picture.
      expect([columns, rows]).toStrictEqual([[], []])
      const torn = pictureOf({ rows: ['abc', 'aba'], colours: { a: '#111111', b: '#222222', c: '#333333' } })
      expect(jumpsOfPlan(torn, plan).columns).toStrictEqual([{ pair: [1, 0], at: [0] }])
    })

    await it('is called by its picture on the sheet, whatever name somebody gives it', async () => {
      const cells = [40, 41, 42, 48, 49, 50, 60].map((id) => ({ id }))
      const grows = { wider: [1], door: { x: 2, y: 1 }, windows: { tiles: [6], rows: [1] } }
      const [hut, mill] = ['Hut', 'Mill'].map((name) => buildingOfPicture(name, SIZE, grows, cells))
      expect([hut.id, mill.id, mill.name]).toStrictEqual(['picture-40', 'picture-40', 'Mill'])
      expect([hut.tiles, hut.windows?.tiles, hut.above]).toStrictEqual([
        [
          [
            [40, 41, 42],
            [48, 49, 50],
          ],
        ],
        [60],
        1,
      ])
      expect(isSheetBuilding(hut)).toBe(true)
      // One that is there already keeps what it is called.
      expect(buildingOfPicture('Hut', SIZE, grows, cells, 'hut').id).toBe('hut')
    })
  })
}
