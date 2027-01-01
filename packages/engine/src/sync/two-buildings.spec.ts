/** Two people who say in the same moment what one can build of a sheet. */

import { describe, expect, it } from '@gjsify/unit'

import type { SheetBuilding } from '../resource/sheet-building.ts'
import type { SpriteSetData } from '../types/data/SpriteSetData.ts'
import { applySpriteSetUpdate, createSpriteSetUpdateOp } from './project-operations.ts'

const building = (id: string, more: Partial<SheetBuilding> = {}): SheetBuilding => ({
  ...{ id, name: id, tiles: [[[1, 2, 3]]], wider: [1] },
  ...more,
})
const HOUSE = building('house')

/** A sheet with these buildings; anything may stand in its file. */
const sheet = (buildings?: unknown): SpriteSetData => ({
  ...{ version: '1.0.0', id: 'land', name: 'Land', spriteWidth: 16, spriteHeight: 16, columns: 4, rows: 1 },
  sprites: [0, 1, 2, 3].map((id) => ({ id, col: id, row: 0 })),
  ...(buildings === undefined ? {} : { buildings: buildings as SheetBuilding[] }),
})

/** What is there when the edits of both, made of the same sheet, came in this order and in the other one. */
function bothOrders(start: unknown, mia: unknown, tom: unknown): (readonly SheetBuilding[] | undefined)[] {
  const edit = (to: unknown) =>
    createSpriteSetUpdateOp({ peerId: 'p', seq: 0, data: sheet(to), before: sheet(start) }).payload
  return [
    [mia, tom],
    [tom, mia],
  ].map(([first, then]) => applySpriteSetUpdate(applySpriteSetUpdate(sheet(start), edit(first)), edit(then)).buildings)
}
const namesIn = (orders: ReturnType<typeof bothOrders>) => orders.map((all) => all?.map(({ id }) => id).sort())

export default async () => {
  await describe('two people and the buildings of one sheet', async () => {
    await it('both keep the one they made, be it the first of the sheet or one more', async () => {
      const [hut, mill] = [building('picture-1'), building('picture-9')]
      expect(namesIn(bothOrders(undefined, [hut], [mill]))).toStrictEqual([
        ['picture-1', 'picture-9'],
        ['picture-1', 'picture-9'],
      ])
      const all = ['house', 'picture-1', 'picture-9']
      expect(namesIn(bothOrders([HOUSE], [HOUSE, hut], [HOUSE, mill]))).toStrictEqual([all, all])
    })

    await it('make one and not two when both make it of the same picture: the later one counts whole', async () => {
      const [wide, high] = [building('picture-1'), building('picture-1', { wider: undefined, taller: [0] })]
      expect(bothOrders([HOUSE], [HOUSE, wide], [HOUSE, high])).toStrictEqual([
        [HOUSE, high],
        [HOUSE, wide],
      ])
    })

    await it('keep what each of them changed about one that is there', async () => {
      const door = building('house', { door: { x: 1, y: 0 } })
      const ends = building('house', { wider: [0, 2] })
      const both = building('house', { door: { x: 1, y: 0 }, wider: [0, 2] })
      for (const all of bothOrders([HOUSE], [door], [ends])) expect(all).toStrictEqual([both])
    })

    await it('do not get one back that somebody took away', async () => {
      const painted = building('house', { name: 'Mill' })
      const hut = building('picture-1')
      for (const all of bothOrders([HOUSE, hut], [hut], [painted, hut])) expect(all).toStrictEqual([hut])
      // And no empty list stays.
      for (const all of bothOrders([HOUSE], undefined, [painted])) expect(all).toBe(undefined)
    })

    await it('leave in the file what nobody can read', async () => {
      const odd = [{ name: 'old' }, 7, { name: 'older' }]
      for (const all of bothOrders(odd, [...odd, building('a')], [...odd, building('b')])) {
        expect(all?.slice(0, 3)).toStrictEqual(odd)
        expect(all?.length).toBe(5)
      }
      // No list at all counts as none, for whoever adds one.
      for (const all of bothOrders({ no: 'list' }, [building('a')], [building('b')])) expect(all?.length).toBe(2)
    })
  })
}
