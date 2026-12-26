import { describe, expect, it } from '@gjsify/unit'

import { asChosen, inOrder, ListOrder } from './list-order.ts'

const parts = [
  { id: 'a', name: 'Tower 10' },
  { id: 'b', name: 'cave' },
  { id: 'c', name: 'Tower 9' },
  { id: 'd', name: 'Öland' },
]
const ids = (order: ListOrder, used: string[] = []) =>
  inOrder(parts, order, used)
    .map(({ id }) => id)
    .join('')

export default async () => {
  await describe('the order of a long list', async () => {
    await it('stands as it was made, and leaves the list itself alone', async () => {
      expect(ids(ListOrder.Made, ['c'])).toBe('abcd')
      ids(ListOrder.Name)
      expect(parts[0].id).toBe('a')
    })

    await it('goes by name as people read: 9 before 10, small and big letters alike', async () => {
      expect(ids(ListOrder.Name)).toBe('bdca')
    })

    await it('puts what was opened last first, and the rest as it was made', async () => {
      expect(ids(ListOrder.Used, ['d', 'gone', 'b'])).toBe('dbac')
    })

    await it('is the chosen one where a long list is shown again, and a short one stands as it was made', async () => {
      const memory = (order: ListOrder) => ({ orderOf: () => order, usedIn: () => ['c'] })
      const shown = (order: ListOrder, longFrom: number) =>
        asChosen(parts, 'maps', memory(order), longFrom)
          .map(({ id }) => id)
          .join('')
      const all = [ListOrder.Made, ListOrder.Name, ListOrder.Used]
      expect(all.map((order) => shown(order, 4))).toStrictEqual(['abcd', 'bdca', 'cabd'])
      expect(all.map((order) => shown(order, 5))).toStrictEqual(['abcd', 'abcd', 'abcd'])
    })
  })
}
