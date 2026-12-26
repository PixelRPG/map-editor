import { describe, expect, it } from '@gjsify/unit'
import type { MapData } from '@pixelrpg/engine'
import type { ActionMapQuestion } from '@pixelrpg/gjs'
import { mapsToShowOn, ownerOn } from './walk-places.ts'

const map = (id: string, ...things: [id: string, defId: string][]) =>
  ({ id, objectPlacements: things.map(([thing, defId]) => ({ id: thing, defId, tileX: 0, tileY: 0 })) }) as MapData
const MAPS = [
  map('village', ['ann', 'person'], ['guard-1', 'guard'], ['guard-2', 'guard']),
  map('cave', ['guard-3', 'guard']),
  map('beach'),
]
const way = (target: string, targetPlacementId?: string) =>
  ({
    kind: 'way',
    flags: {},
    who: null,
    walks: [{ id: 'w', type: 'move-route', target, steps: [], targetPlacementId }],
  }) as Extract<ActionMapQuestion, { kind: 'way' }>
const LOOK = { kind: 'look' } as const

export default async () => {
  await describe('where the way of a walk is drawn', async () => {
    await it('is the map a thing stands on, for its own list', async () => {
      const home = { kind: 'placement', mapId: 'village', placementId: 'ann' } as const
      expect(mapsToShowOn(home, way('placement', 'guard-3'), MAPS)).toStrictEqual(['village'])
      expect(ownerOn(home, MAPS[0])).toBe('ann')
    })

    await it('is where the one who walks stands, whoever has the list', async () => {
      const homes = [
        { kind: 'routine', id: 'r' },
        { kind: 'entity', id: 'person' },
      ] as const
      for (const home of homes) expect(mapsToShowOn(home, way('placement', 'guard-3'), MAPS)).toStrictEqual(['cave'])
    })

    await it('is every map a kind of thing stands on, and none for a routine', async () => {
      const guard = { kind: 'entity', id: 'guard' } as const
      expect(mapsToShowOn(guard, way('this'), MAPS)).toStrictEqual(['village', 'cave'])
      expect(mapsToShowOn(guard, LOOK, MAPS)).toStrictEqual(['village', 'cave'])
      expect(mapsToShowOn({ kind: 'routine', id: 'r' }, way('this'), MAPS)).toStrictEqual([])
    })

    await it('names the thing only when there is one of its kind on the map', async () => {
      const guard = { kind: 'entity', id: 'guard' } as const
      expect([ownerOn(guard, MAPS[0]), ownerOn(guard, MAPS[1]), ownerOn(guard, MAPS[2])]).toStrictEqual([
        '',
        'guard-3',
        '',
      ])
    })
  })
}
