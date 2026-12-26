import { describe, expect, it } from '@gjsify/unit'
import { type GameProjectData, GameProjectFormat, type MapData, MapFormat } from '@pixelrpg/engine'

import { takenThingIds } from './placed-things.ts'
import { unreadOnMaps } from './unread-on-maps.ts'

const project = (): GameProjectData =>
  GameProjectFormat.open(
    JSON.stringify({
      id: 'game',
      name: 'Game',
      version: '1.0.0',
      startup: { initialMapId: 'wood' },
      maps: [{ id: 'wood', name: 'Wood', path: 'maps/wood.json', type: 'map' }],
      spriteSets: [],
      entityLibrary: [
        { id: 'chest', name: 'Chest', components: [] },
        { id: 'robot', name: 'Robot', components: [{ type: 'motor' }] },
      ],
    }),
  )

const map = (id: string, more: object): MapData =>
  MapFormat.open(
    JSON.stringify({
      id,
      version: '1.0.0',
      tileWidth: 16,
      tileHeight: 16,
      columns: 4,
      rows: 4,
      layers: [{ id: 'ground', name: 'Ground', visible: true }],
      ...more,
    }),
  )

const at = { layerId: 'sky', tileX: 0, tileY: 0 }

export default async () => {
  await describe('what a map opened without', async () => {
    await it('is said by name, for each map that lacks something', async () => {
      const wood = map('wood', {
        layers: [
          { id: 'ground', name: 'Ground', visible: true },
          { id: 'sky', name: 'Sky', visible: true, plane: 'sky' },
        ],
        zones: [{ id: 'z1', name: 'Pond', shape: 'circle' }, 'river'],
        objectPlacements: [
          { ...at, id: 'a', defId: 'chest' },
          { ...at, id: 'b', defId: 'robot' },
          { ...at, id: 'c', defId: 'chest', overrides: { name: 'Gold' } },
          { ...at, id: 'd', inline: { id: 'x', name: 'Bird', components: [] } },
          { ...at, id: 'e', defId: 'nobody' },
        ],
        music: { playlist: [] },
      })
      expect(unreadOnMaps(project(), [wood, map('hut', {})])).toStrictEqual([
        { mapId: 'wood', names: ['Sky', 'Pond', '', 'Chest', 'Robot', 'Gold', 'Bird', '', ''] },
      ])
    })

    await it('still holds the id of its thing in the library', async () => {
      const placement = { ...at, id: 'a', defId: 'dragon' }
      const ids = takenThingIds(project(), [map('wood', { objectPlacements: [null, placement] })])
      expect(ids.has('dragon')).toBe(true)
    })
  })
}
