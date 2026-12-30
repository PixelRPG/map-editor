import { describe, expect, it } from '@gjsify/unit'
import { handOver } from './hand-over.ts'

const bags = (all: Record<string, number>) =>
  Object.fromEntries(Object.entries(all).map(([id, pear]) => [id, { bag: { pear } }]))
const parts = (all: Record<string, number>, qty: number, seats = ['me', 'ana', 'bo'], starter = 'ana') =>
  handOver(bags(all), seats, { starter, itemId: 'pear', qty }).map(({ playerId, qty: n }) => `${playerId} ${n}`)

export default async () => {
  await describe('whose bag a list takes from', async () => {
    await it('is the starter’s first, then the others’ by their seats, then of whoever has stopped', async () => {
      const all = { gone: 9, bo: 2, me: 1, ana: 2 }
      expect(parts(all, 2)).toStrictEqual(['ana 2'])
      expect(parts(all, 4)).toStrictEqual(['ana 2', 'me 1', 'bo 1'])
      expect(parts(all, 7)).toStrictEqual(['ana 2', 'me 1', 'bo 2', 'gone 2'])
      expect(parts({ me: 1, ana: 0 }, 1)).toStrictEqual(['me 1'])
    })

    await it('is asked for what nobody has of the starter, as while one plays alone', async () => {
      expect(parts({ ana: 1 }, 3, [])).toStrictEqual(['ana 3'])
      expect(parts({ me: 1, ana: 1 }, 5)).toStrictEqual(['ana 4', 'me 1'])
      expect(parts({}, 1, [])).toStrictEqual(['ana 1'])
    })
  })
}
