import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData } from '../types/data/index.ts'
import { findArrivals } from './arrivals.ts'

const to = (targetMapId: string, targetTileX: number, targetTileY = 0) => ({ targetMapId, targetTileX, targetTileY })
const go = (id: string, x: number) => ({ id, type: 'teleport', ...to('cave', x) })

const data = {
  entityLibrary: [
    {
      id: 'door',
      name: 'Door',
      components: [{ type: 'teleport', ...to('cave', 1) }],
      states: [{ id: 's', when: { flag: 'a' }, components: [{ type: 'teleport', ...to('cave', 2) }] }],
    },
    { id: 'unused', name: 'Unused', components: [{ type: 'teleport', ...to('cave', 99) }] },
  ],
  items: [{ id: 'horn', name: 'Horn', kind: 'thing', use: { actions: [go('blow', 3)] } }],
  routines: [
    { id: 'r', name: 'R', actions: [null, { id: 'b', type: 'ask', options: [{ id: 'o', actions: [go('deep', 4)] }] }] },
  ],
} as unknown as GameProjectData

const maps = [
  {
    id: 'town',
    objectPlacements: [
      { id: 'd1', layerId: 'l', tileX: 0, tileY: 0, defId: 'door' },
      {
        id: 'd2',
        layerId: 'l',
        tileX: 1,
        tileY: 0,
        inline: { id: 'x', name: 'X', components: [{ type: 'teleport', ...to('', 5) }] },
      },
    ],
  },
] as unknown as MapData[]

export default async () => {
  await describe('findArrivals', async () => {
    await it('finds doors, their states and actions at any depth, and only of things that stand somewhere', async () => {
      const town = { mapId: 'town', placementId: 'd1' }
      expect(findArrivals(data, maps)).toStrictEqual([
        { mapId: 'cave', tileX: 3, tileY: 0, from: null },
        { mapId: 'cave', tileX: 4, tileY: 0, from: null },
        { mapId: 'cave', tileX: 1, tileY: 0, from: town },
        { mapId: 'cave', tileX: 2, tileY: 0, from: town },
      ])
    })
  })
}
