import { describe, expect, it } from '@gjsify/unit'

import type { GameProjectData, MapData } from '../types/data/index.ts'
import { listPlaces, withLooks } from './looks.ts'

const call = (routineId: string) => ({ id: `to-${routineId}`, type: 'call-routine', routineId })
const list = (...actions: object[]) => [{ type: 'actions', actions }]

export default async () => {
  await describe('where the camera looks', async () => {
    const look = (tileX: number, more: object = {}) => ({
      id: 'l',
      type: 'camera-look-at',
      target: 'tile',
      tileX,
      tileY: 2,
      ...more,
    })

    await it('is changed in steps inside steps, and what follows somebody stays', async () => {
      const inAsk = {
        id: 'i',
        type: 'ask',
        options: [
          { id: 'yes', actions: [look(1)] },
          { id: 'no', actions: [look(5)] },
        ],
      }
      const thing = { id: 'a', components: list(inAsk, look(1, { target: 'player' })) }
      const moved = withLooks(thing, ({ tileX, tileY }) => (tileX === 1 ? { tileX: 7, tileY } : null))
      expect(JSON.stringify(moved)).toBe(JSON.stringify(thing).replace('"tileX":1', '"tileX":7'))
      expect(withLooks(thing, () => null) === thing).toBe(true)
    })
  })

  await describe('where a list runs', async () => {
    const data = {
      entityLibrary: [{ id: 'mayor', name: 'Mayor', components: list(call('feast')) }],
      items: [{ id: 'horn', name: 'Horn', use: { actions: [call('blown')] } }],
      routines: [
        { id: 'feast', name: 'Feast', actions: [call('dance')] },
        { id: 'dance', name: 'Dance', actions: [call('feast')] },
        { id: 'blown', name: 'Blown', actions: [] },
        { id: 'idle', name: 'Idle', actions: [] },
      ],
    } as unknown as GameProjectData
    const maps = [
      { id: 'village', objectPlacements: [{ id: 'p1', defId: 'mayor', layerId: 'a', tileX: 1, tileY: 1 }] },
      { id: 'hall', objectPlacements: [{ id: 'p2', defId: 'mayor', layerId: 'a', tileX: 1, tileY: 1 }] },
    ] as unknown as MapData[]
    const places = listPlaces(data, maps)

    await it('is wherever whoever calls it stands, also where two call each other', async () => {
      expect(places.ofEntity('mayor').map(({ mapId }) => mapId)).toStrictEqual(['village', 'hall'])
      expect(places.ofRoutine('dance')?.map(({ placementId }) => placementId)).toStrictEqual(['p1', 'p2'])
    })

    await it('can be anywhere for an item, and is nowhere for one nobody calls', async () => {
      expect(places.ofRoutine('blown')).toBe(null)
      expect(places.ofRoutine('idle')).toStrictEqual([])
    })
  })
}
