import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData } from '../types/data/index.ts'
import { type Arrival, findArrivals, waysInto } from './arrivals.ts'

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

const door = (from: string, mapId: string): Arrival => ({
  mapId,
  tileX: 0,
  tileY: 0,
  from: { mapId: from, placementId: `${from}-${mapId}` },
})
/** The maps one comes in from, on three maps in a row, or with other doors. */
const comesFrom = (mapId: string, startMapId: string, doors = ROW) =>
  waysInto(doors, mapId, { startMapId, mapIds: ['one', 'two', 'three'] }).map(({ from }) => from?.mapId)
const ROW = [door('three', 'two'), door('two', 'one'), door('one', 'two'), door('two', 'three')]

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

  await describe('waysInto', async () => {
    await it('is the door from the map before, wherever the game begins', async () => {
      expect(comesFrom('two', 'one')).toStrictEqual(['one'])
      expect(comesFrom('two', 'two')).toStrictEqual(['one'])
      expect(comesFrom('three', 'one')).toStrictEqual(['two'])
    })

    await it('is none where the only door leads back', async () => {
      expect(comesFrom('one', 'one')).toStrictEqual([])
    })

    await it('goes by the way from the start, not by the order of the maps', async () => {
      expect(comesFrom('two', 'three')).toStrictEqual(['three', 'one'])
    })

    await it('keeps a door from a map nothing leads to from here', async () => {
      expect(comesFrom('one', 'one', [door('three', 'one')])).toStrictEqual(['three'])
    })

    await it('leaves out a door of the map itself, an item, and doors to other maps', async () => {
      const item: Arrival = { ...door('two', 'one'), from: null }
      expect(comesFrom('one', 'one', [door('one', 'one'), item, door('three', 'two')])).toStrictEqual([])
    })
  })
}
