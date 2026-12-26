import { describe, expect, it } from '@gjsify/unit'
import type { MapData, MapReference } from '@pixelrpg/engine'

import { DAY_MS, DeletedMaps } from './deleted-maps.ts'
import { doorsToNowhere, onFreeSlot, withoutWhatIsGone } from './map-comes-back.ts'

const deleted = (id: string) => ({
  reference: { id } as MapReference,
  mapData: { id, layers: [] } as unknown as MapData,
  followedBy: [],
  wasLedTo: false,
})

export default async () => {
  await describe('DeletedMaps', async () => {
    await it('has the last one first, and each for a month', async () => {
      const clock = { now: 100 * DAY_MS }
      const maps = new DeletedMaps(null, () => clock.now)
      const ids = () => maps.list().map(({ reference }) => reference.id)
      maps.keep(deleted('forest'))
      clock.now += DAY_MS
      maps.keep(deleted('cave'))
      expect(ids()).toStrictEqual(['cave', 'forest'])
      clock.now += 29 * DAY_MS + 1
      expect(ids()).toStrictEqual(['cave'])
    })

    await it('does not change with the map somebody still holds', async () => {
      const maps = new DeletedMaps()
      const map = deleted('forest')
      maps.keep(map)
      map.mapData.name = 'Something else'
      expect(maps.find('forest')?.mapData.name).toBe(undefined)
    })

    await it('forgets the maps of the game before', async () => {
      const maps = new DeletedMaps()
      maps.open('/games/one/game-project.json')
      maps.keep(deleted('forest'))
      maps.open('/games/two/game-project.json')
      expect(maps.list()).toStrictEqual([])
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
      expect(onFreeSlot(map, { x: 20, y: 20 }, [{ x: 400, y: 20 }])).toBe(map)
      expect(onFreeSlot(map, { x: 20, y: 20 }, [{ x: 20, y: 30 }]).editorData).not.toStrictEqual(map.editorData)
    })

    await it('counts the doors to maps that are gone, and none to itself', async () => {
      const inline = (placement: { inline?: unknown }) => placement.inline as never
      expect(doorsToNowhere(map, new Set(['cave']), inline)).toBe(0)
      expect(doorsToNowhere(map, new Set(), inline)).toBe(1)
      expect(doorsToNowhere({ ...map, id: 'cave' }, new Set(), inline)).toBe(0)
    })
  })
}
