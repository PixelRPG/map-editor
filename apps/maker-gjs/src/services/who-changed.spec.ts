import { describe, expect, it } from '@gjsify/unit'

import { WhoChanged } from './who-changed.ts'

const tile = (tileX: number, layerId = 'ground') => ({ layerId, tileX, tileY: 0, spriteId: 1 })
const fill = (...columns: number[]) => ({ layerId: 'ground', cells: columns.map((x) => ({ tileX: x, tileY: 0 })) })

export default async () => {
  await describe('WhoChanged', async () => {
    await it('knows the last one who painted a tile, on this map and layer', async () => {
      const who = new WhoChanged()
      who.note('forest', fill(1, 2), 'Mia')
      who.note('forest', tile(2), 'Tom')
      expect([who.find('forest', tile(1)), who.find('forest', tile(2))]).toStrictEqual(['Mia', 'Tom'])
      expect([who.find('cave', tile(1)), who.find('forest', tile(1, 'roof'))]).toStrictEqual([null, null])
    })

    await it('knows the layer of each cell of a piece', async () => {
      const who = new WhoChanged()
      who.note('forest', { layerId: 'ground', cells: [{ layerId: 'roof', tileX: 1, tileY: 0 }] }, 'Mia')
      expect([who.find('forest', tile(1, 'roof')), who.find('forest', tile(1))]).toStrictEqual(['Mia', null])
    })

    await it('names nobody where it was several, or somebody without a name', async () => {
      const who = new WhoChanged()
      who.note('forest', tile(1), 'Mia')
      who.note('forest', tile(2), 'Tom')
      expect(who.find('forest', fill(1, 2))).toBeNull()
      expect(who.find('forest', fill(1, 5))).toBe('Mia')
      who.note('forest', tile(1), null)
      expect(who.find('forest', tile(1))).toBeNull()
    })

    await it('tells things, layers and zones from tiles', async () => {
      const who = new WhoChanged()
      who.note('forest', { placement: { id: 'chest', layerId: 'ground', tileX: 1, tileY: 0 } }, 'Mia')
      who.note('forest', { layerId: 'ground', name: 'Grass' }, 'Tom')
      who.note('forest', { zoneId: null, cells: [], previous: [{ zoneId: 'pond' }] }, 'Eva')
      expect(who.find('forest', { placement: { id: 'chest' } })).toBe('Mia')
      expect(who.find('forest', { layer: { id: 'ground' } })).toBe('Tom')
      expect(who.find('forest', { zoneId: 'pond' })).toBe('Eva')
      expect(who.find('forest', tile(1))).toBeNull()
    })

    await it('takes nonsense from the wire, and forgets the oldest when it is a lot', async () => {
      const who = new WhoChanged(2)
      for (const nonsense of [null, 7, {}, { placement: {} }, { zoneId: 3, previous: 'x' }]) {
        who.note('forest', nonsense, 'Mia')
        expect(who.find('forest', nonsense)).toBeNull()
      }
      who.note('forest', fill(1, 2, 3), 'Mia')
      expect([1, 2, 3].map((x) => who.find('forest', tile(x)))).toStrictEqual([null, 'Mia', 'Mia'])
    })
  })
}
