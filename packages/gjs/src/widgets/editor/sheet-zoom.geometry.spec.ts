import { describe, expect, it } from '@gjsify/unit'

import { nearestStep, scaleForWish, sheetSteps, stepFrom, wishOf } from './sheet-zoom.geometry.ts'
import type { SheetGrid } from './tile-sheet.geometry.ts'

const sheet = (columns: number, rows: number, tile = 16, spacing = 0): SheetGrid => ({
  columns,
  rows,
  tileWidth: tile,
  tileHeight: tile,
  margin: 0,
  spacing,
  imageWidth: columns * (tile + spacing) - spacing,
  imageHeight: rows * (tile + spacing) - spacing,
})

const PHONE = { width: 328, height: 380 }
const DESKTOP = { width: 688, height: 540 }

export default async () => {
  await describe('the steps of a sheet of tiles', async () => {
    await it('begin where all of it is seen and go on in whole factors', async () => {
      expect([...sheetSteps(sheet(57, 31, 16, 1), PHONE)]).toStrictEqual([1 / 3, 1, 2, 3, 4, 5, 6, 7, 8])
      expect([...sheetSteps(sheet(32, 32), DESKTOP)]).toStrictEqual([1, 2, 3, 4, 5, 6, 7, 8])
    })

    await it('do not go below the usual size for a sheet that fits', async () => {
      expect(sheetSteps(sheet(4, 4), PHONE)[0]).toBe(3)
      expect(sheetSteps(sheet(8, 4), PHONE)[0]).toBe(2)
    })

    await it('keep the size a large drawing has, and end at a pixel for a pixel', async () => {
      const steps = sheetSteps(sheet(4, 1, 512), DESKTOP)
      expect([...steps]).toStrictEqual([1 / 3, 1 / 2, 1])
    })

    await it('are the usual size before there is any room', async () => {
      expect(scaleForWish(sheet(57, 31), { width: 0, height: 0 }, 'all')).toBe(3)
    })

    await it('go one on, and stay at both ends', async () => {
      const steps = [1 / 3, 1, 2]
      expect([1 / 3, 1, 2].map((scale) => stepFrom(steps, scale, 1))).toStrictEqual([1, 2, 2])
      expect([1 / 3, 1, 2].map((scale) => stepFrom(steps, scale, -1))).toStrictEqual([1 / 3, 1 / 3, 1])
    })

    await it('are taken by two fingers in proportion', async () => {
      const steps = [1 / 3, 1, 2, 3]
      expect([0.1, 0.5, 0.7, 1.5, 2.4, 9].map((scale) => nearestStep(steps, scale))).toStrictEqual([
        1 / 3,
        1 / 3,
        1,
        2,
        2,
        3,
      ])
    })
  })

  await describe('what somebody wants to see', async () => {
    await it('is as large on a sheet of other tiles', async () => {
      const wish = wishOf(sheet(57, 31), PHONE, 4)
      expect(scaleForWish(sheet(20, 20, 32), PHONE, wish)).toBe(2)
    })

    await it('stays "all of it" on a sheet of another size and in another room', async () => {
      const wish = wishOf(sheet(57, 31, 16, 1), PHONE, 1 / 3)
      expect(wish).toBe('all')
      expect(scaleForWish(sheet(32, 32), PHONE, wish)).toBe(1 / 2)
      expect(scaleForWish(sheet(57, 31, 16, 1), DESKTOP, wish)).toBe(1 / 2)
    })

    await it('is no wish for all where the usual size already shows it', async () => {
      expect(wishOf(sheet(4, 4), PHONE, 3)).toBe(48)
    })
  })
}
