import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectResource } from '@pixelrpg/engine'

import { DoorsOfGame } from './doors-of-game.ts'

const DOOR = {
  id: 'door',
  name: 'Oak door',
  components: [{ type: 'trigger', on: 'walk-onto' }, { type: 'teleport' }],
}

const leads = (id: string, targetMapId: string, tileX = 1) => ({
  ...{ id, layerId: 'ground', tileX, tileY: 1, defId: 'door' },
  overrides: { components: [{ type: 'teleport', targetMapId, targetTileX: 2, targetTileY: 2 }] },
})

/** A village, a cave and a map that could not be loaded, with `inCave` in the cave. */
function game(...inCave: object[]) {
  const map = (id: string, name: string, objectPlacements: object[]) => {
    const size = { columns: 4, rows: 4, tileWidth: 16, tileHeight: 16 }
    const layers = [{ id: 'ground', name: 'Ground', sprites: [] }]
    return { mapData: { id, name, ...size, layers, objectPlacements }, tileMaps: () => [] }
  }
  const maps = new Map<string, object>([
    ['village', map('village', 'Village', [])],
    ['cave', map('cave', 'Cave', inCave)],
    ['lost', {}],
  ])
  const resource = { maps, data: { entityLibrary: [DOOR] } } as unknown as GameProjectResource
  return new DoorsOfGame(() => resource)
}

const door = (targetMapId?: string) => ({
  tile: { x: 1, y: 1 },
  definition: DOOR as never,
  teleport: { targetMapId },
  libraryId: 'door',
})

export default async () => {
  await describe('the doors of the open game', async () => {
    await it('could lead to every map that is there, the own one as well', async () => {
      expect(
        game()
          .targets(false)
          .map(({ name }) => name),
      ).toStrictEqual(['Village', 'Cave'])
    })

    await it('are told which maps have a way back already, but not for the map they are on', async () => {
      const ways = (doors: DoorsOfGame) =>
        doors.targetsOf('village', door(), false).map(({ id, wayBack }) => [id, wayBack])
      expect(ways(game(leads('back', 'village')))).toStrictEqual([
        ['village', undefined],
        ['cave', 'Oak door'],
      ])
      expect(ways(game(leads('on', 'lost')))[1]).toStrictEqual(['cave', null])
    })

    await it('count the doors as they are now', async () => {
      const doors = game()
      const [, before] = doors.targets(false)
      const resource = (doors as unknown as { resource(): GameProjectResource }).resource()
      resource.maps.get('cave')?.mapData.objectPlacements?.push(leads('new', 'village') as never)
      expect(doors.targets(false)[1].subtitle === before.subtitle).toBe(false)
    })

    await it('have a way out where the hero has room beside them', async () => {
      expect(game().wayOut('village', door())).toStrictEqual({ tile: { x: 1, y: 2 }, facing: 'down' })
      expect(game().wayOut('lost', door())).toBe(null)
    })

    await it('say nothing about a map that is gone, and leave the tile as it was asked for', async () => {
      const doors = game()
      const tile = { x: 3, y: 3 }
      expect(doors.standingRoom('gone', tile)).toBe(null)
      expect(doors.doorTo('village', 'gone')).toBe(null)
      expect(doors.freeArrival('gone', tile)).toStrictEqual(tile)
      expect(new DoorsOfGame(() => null).targets(false)).toStrictEqual([])
    })
  })
}
