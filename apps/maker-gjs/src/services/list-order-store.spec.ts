import { describe, expect, it } from '@gjsify/unit'

import { ListOrder } from './list-order.ts'
import { parseListOrders, withUsed } from './list-order-store.ts'

const NOTHING = { orders: {}, used: {} }

export default async () => {
  await describe('list-order-store', async () => {
    await it('reads what it wrote, and drops what it does not know', async () => {
      const stored = {
        orders: { maps: 'name', things: 'colour' },
        used: { '/a': { maps: ['x'], people: [1] }, '/b': 3 },
      }
      expect(parseListOrders(JSON.stringify(stored))).toStrictEqual({
        orders: { maps: ListOrder.Name },
        used: { '/a': { maps: ['x'] }, '/b': {} },
      })
      expect(parseListOrders('no')).toStrictEqual(NOTHING)
      expect(parseListOrders('[]')).toStrictEqual(NOTHING)
    })

    await it('puts the last one first, once, for one list of one game', async () => {
      let all = withUsed(NOTHING, '/a', 'maps', 'x')
      all = withUsed(all, '/a', 'maps', 'y')
      all = withUsed(all, '/a', 'things', 'x')
      all = withUsed(all, '/b', 'maps', 'z')
      all = withUsed(all, '/a', 'maps', 'x')
      expect(all.used).toStrictEqual({ '/b': { maps: ['z'] }, '/a': { maps: ['x', 'y'], things: ['x'] } })
    })

    await it('forgets the game nobody opened for longest', async () => {
      let all = parseListOrders('{}')
      for (let i = 0; i < 40; i++) all = withUsed(all, `/${i}`, 'maps', 'x')
      expect(Object.keys(all.used).length).toBe(32)
      expect('/0' in all.used).toBe(false)
    })
  })
}
