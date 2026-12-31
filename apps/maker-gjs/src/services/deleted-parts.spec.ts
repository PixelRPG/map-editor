import { describe, expect, it } from '@gjsify/unit'
import type { FlagData, MapData, MapReference } from '@pixelrpg/engine'
import { closeness, layMaps } from '@pixelrpg/gjs/atlas-layout'

import { DAY_MS, DeletedParts } from './deleted-parts.ts'
import { doorsToNowhere, newInWorld, onFreeSpot, withoutWhatIsGone } from './map-comes-back.ts'
import { buildAtlasScenes } from './project-loader.ts'

const deleted = (id: string) => ({
  kind: 'map' as const,
  reference: { id } as MapReference,
  mapData: { id, layers: [] } as unknown as MapData,
  followedBy: [],
  wasLedTo: false,
})

export default async () => {
  await describe('DeletedParts', async () => {
    await it('has the last one first, and each for a month', async () => {
      const clock = { now: 100 * DAY_MS }
      const maps = new DeletedParts(null, () => clock.now)
      const ids = () => maps.list('map').map(({ reference }) => reference.id)
      maps.keep(deleted('forest'))
      clock.now += DAY_MS
      maps.keep(deleted('cave'))
      expect(ids()).toStrictEqual(['cave', 'forest'])
      clock.now += 29 * DAY_MS + 1
      expect(ids()).toStrictEqual(['cave'])
    })

    await it('does not change with the map somebody still holds', async () => {
      const maps = new DeletedParts()
      const map = deleted('forest')
      maps.keep(map)
      map.mapData.name = 'Something else'
      expect(maps.find('map', 'forest')?.mapData.name).toBe(undefined)
    })

    await it('forgets the maps of the game before', async () => {
      const maps = new DeletedParts()
      maps.open('/games/one/game-project.json')
      maps.keep(deleted('forest'))
      maps.open('/games/two/game-project.json')
      expect(maps.list('map')).toStrictEqual([])
    })

    await it('tells one kind from the other, also with the same id', async () => {
      let changes = 0
      const parts = new DeletedParts()
      parts.onChanged = () => changes++
      parts.keep(deleted('forest'))
      parts.keep({ kind: 'flag', flag: { id: 'forest' } as FlagData })
      parts.drop('map', 'forest')
      parts.drop('map', 'forest')
      expect([parts.list('map').length, parts.list('flag').length, changes]).toStrictEqual([0, 1, 3])
    })
  })

  await describe('a map that comes back', async () => {
    const map = {
      id: 'forest',
      tileWidth: 16,
      columns: 4,
      rows: 4,
      layers: [{ id: 'l', sprites: [{ x: 0, y: 0, spriteSetId: 'a', spriteId: 1 }] }, { id: 'things' }],
      spriteSets: [{ id: 'a' }],
      objectPlacements: [
        { id: 'sign', defId: 'sign' },
        { id: 'own', inline: { id: 'own', components: [{ type: 'teleport', targetMapId: 'cave' }] } },
      ],
      editorData: { atlasX: 20, atlasY: 20 },
    } as unknown as MapData

    await it('keeps what the game still has, to the letter', async () => {
      const project = { spriteSets: [{ id: 'a' }], entityLibrary: [{ id: 'sign' }] } as never
      expect(withoutWhatIsGone(map, project)).toStrictEqual({ map, tiles: 0, things: 0 })
    })

    await it('lies where it was, or beside the map that lies there now', async () => {
      const at = (atlasX: number, atlasY: number) => ({ ...map, id: 'other', editorData: { atlasX, atlasY } })
      const here = { ...map, editorData: { atlasX: 20, atlasY: 20, custom: 1 } }
      expect(onFreeSpot(here, [at(400, 20)])).toBe(here)
      const others = [at(20, 21), at(20, 90)]
      const { editorData } = onFreeSpot(here, others)
      expect(editorData).not.toStrictEqual(here.editorData)
      expect(editorData).toStrictEqual({ ...here.editorData, atlasX: editorData?.atlasX, atlasY: editorData?.atlasY })
      const moved = { ...here, editorData }
      expect(onFreeSpot(moved, others)).toBe(moved)
    })

    await it('lies as near to the door that leads there as it can when it is new', async () => {
      const wide = { ...map, id: 'village', columns: 100, rows: 40, editorData: { atlasX: 300, atlasY: 0 } } as MapData
      // At the right edge of a card that is 200 wide.
      const { editorData } = newInWorld(map, { mapId: 'village', tileX: 99, tileY: 20 }, [wide])
      expect(editorData).toStrictEqual({ atlasX: 505, atlasY: 36 })
      expect(newInWorld(map, undefined, [])).toBe(map)
    })

    await it('is as far from the others as is usual there, so that it does not draw them apart', async () => {
      const at = (id: string, atlasX: number, atlasY: number) =>
        ({ ...map, id, columns: 40, rows: 40, editorData: { atlasX, atlasY } }) as MapData
      const others = [at('village', -900, 0), at('forest', 0, 40), at('cave', 0, 900)]
      const usual = closeness(buildAtlasScenes(others))
      expect(Math.round(usual)).toBe(10)
      const doors = [{ mapId: 'forest', tileX: 39, tileY: 5 }, { mapId: 'gone', tileX: 0, tileY: 0 }, undefined]
      for (const door of doors) {
        const scenes = buildAtlasScenes([...others, newInWorld({ ...map, id: 'mill' }, door, others)])
        expect(Math.abs(closeness(scenes) - usual) < 0.1).toBe(true)
        const [, forest, , mill] = layMaps(scenes, usual)
        if (door?.mapId === 'forest') expect(Math.round(mill.x - (forest.x + forest.w))).toBe(5)
      }
    })

    await it('counts the doors to maps that are gone, and none to itself', async () => {
      const inline = (placement: { inline?: unknown }) => placement.inline as never
      expect(doorsToNowhere(map, new Set(['cave']), inline)).toBe(0)
      expect(doorsToNowhere(map, new Set(), inline)).toBe(1)
      expect(doorsToNowhere({ ...map, id: 'cave' }, new Set(), inline)).toBe(0)
    })
  })
}
