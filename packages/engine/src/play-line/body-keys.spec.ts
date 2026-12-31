import { describe, expect, it } from '@gjsify/unit'
import { BodyKeys } from './body-keys.ts'

const mapOf = (...ids: string[]) =>
  ({ objectPlacements: ids.map((id) => ({ id })) }) as ConstructorParameters<typeof BodyKeys>[0]

export default async () => {
  await describe('the numbers of the things of a map', async () => {
    await it('are their places among the ids in order, on every device', async () => {
      const keys = new BodyKeys(mapOf('well', 'apple', 'door'))
      expect(['apple', 'door', 'well', 'none'].map((id) => keys.keyOf(id))).toStrictEqual([0, 1, 2, undefined])
      expect([keys.size, keys.idOf(1), keys.idOf(3)]).toStrictEqual([3, 'door', undefined])
      expect(keys.since(mapOf('door', 'well', 'apple'))).toBe(null)
    })

    await it('stay when somebody builds, and say what was built since', async () => {
      const keys = new BodyKeys(mapOf('well', 'apple', 'door'))
      // A thing that sorts before all others came, and one in the middle went.
      const now = mapOf('well', 'apple', 'aaa')
      expect(keys.since(now)).toStrictEqual({ placed: ['aaa'], removed: ['door'] })
      expect([keys.keyOf('aaa'), keys.keyOf('door'), keys.size]).toStrictEqual([undefined, 1, 3])
    })

    await it('are the same for somebody who comes later and has the map as it is now', async () => {
      const first = new BodyKeys(mapOf('well', 'apple', 'door'))
      const now = mapOf('well', 'apple', 'aaa')
      const later = new BodyKeys(now, first.since(now))
      for (const id of ['well', 'apple', 'door', 'aaa']) expect(later.keyOf(id)).toBe(first.keyOf(id))
      expect(later.size).toBe(first.size)
      // Without it every number means another thing.
      expect(new BodyKeys(now).keyOf('apple')).not.toBe(first.keyOf('apple'))
    })
  })
}
