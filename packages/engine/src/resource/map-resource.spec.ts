import { describe, expect, it } from '@gjsify/unit'
import { MapResource } from './MapResource.ts'
import type { MapData } from '../types/data/index.ts'
import type { SpriteSetResource } from './SpriteSetResource.ts'

export default async () => {
  await describe('MapResource.getSpriteSetResource', async () => {
    await it('falls back to the pre-loaded project-level sets', async () => {
      // Character appearance sheets (e.g. the scientist) live on the
      // project but are not referenced by any map JSON — without the
      // fallback a placed Cast NPC could never resolve its sheet and
      // rendered the diamond marker instead of its sprite.
      const scientist = { data: { id: 'scientist' } } as unknown as SpriteSetResource
      const resource = new MapResource('maps/main.json', {
        headless: true,
        preloadedSpriteSets: new Map([['scientist', scientist]]),
      })
      expect(resource.getSpriteSetResource('scientist')).toBe(scientist)
      expect(resource.getSpriteSetResource('ghost')).toBe(undefined)
    })
  })

  await describe('a map with a sheet that was deleted', async () => {
    await it('loads, with the sheets that are there', async () => {
      const ground = { data: { id: 'ground', sprites: [] } } as unknown as SpriteSetResource
      const sprites = [{ x: 0, y: 0, spriteSetId: 'gone', spriteId: 0 }]
      const mapData = {
        version: '1.0.0',
        id: 'cave',
        name: 'Cave',
        columns: 2,
        rows: 2,
        tileWidth: 16,
        tileHeight: 16,
        layers: [{ id: 'floor', name: 'Floor', type: 'tile', visible: true, plane: 'ground', sprites }],
        spriteSets: ['gone', 'ground'].map((id) => ({
          id,
          path: `../spritesets/${id}.json`,
          type: 'spriteset',
          firstGid: 1,
        })),
      } as unknown as MapData
      const map = new MapResource('/none/maps/cave.json', {
        headless: true,
        mapData,
        preloadedSpriteSets: new Map([['ground', ground]]),
      })
      const failed = await map.load().then(
        () => null,
        (error: Error) => error.message,
      )
      expect(failed).toBe(null)
      expect([...map.getAllSpriteSetResources().keys()]).toStrictEqual(['ground'])
      const seen = () => [map.tilesOf('gone'), map.tilesOf('ground')]
      const cell = { layerId: 'floor', tileX: sprites[0].x, tileY: sprites[0].y }
      expect(seen()).toStrictEqual([[cell], []])
      map.ensureTileMaps()
      expect(seen()).toStrictEqual([[cell], []])
    })
  })

  await describe('what blocks on a map', async () => {
    await it('is asked of the picture with that id, wherever the sheet lists it', async () => {
      const sprites = [{ id: 1, solid: true }, { id: 0 }, { id: 7, solid: true }]
      const layer = [0, 1, 7, 2].map((spriteId, x) => ({ x, y: 0, spriteSetId: 'ground', spriteId }))
      const map = new MapResource('/none/maps/cave.json', {
        headless: true,
        mapData: {
          version: '1.0.0',
          id: 'cave',
          name: 'Cave',
          columns: 4,
          rows: 1,
          tileWidth: 16,
          tileHeight: 16,
          layers: [{ id: 'floor', name: 'Floor', visible: true, plane: 'ground', sprites: layer }],
          spriteSets: [{ id: 'ground', path: '../spritesets/ground.json', type: 'spriteset', firstGid: 1 }],
        } as unknown as MapData,
        preloadedSpriteSets: new Map([
          ['ground', { data: { id: 'ground', sprites }, sprites: {}, animations: {} } as unknown as SpriteSetResource],
        ]),
      })
      await map.load()
      map.ensureTileMaps()
      const tiles = map.getTileMapForPlane('ground')?.tiles ?? []
      expect(tiles.map(({ isSolid }) => isSolid)).toStrictEqual([false, true, true, false])
    })
  })

  await describe('MapResource.getFirstLayerId', async () => {
    await it('returns the first layer regardless of visibility (paint-target fallback)', async () => {
      const resource = new MapResource('maps/main.json', { headless: true })
      const withData = resource as unknown as { _mapData: unknown }
      withData._mapData = {
        layers: [
          { id: 'background', visible: false },
          { id: 'ground', visible: true },
        ],
      }
      // The first layer is hidden — it must STILL be the fallback target,
      // not silently redirected to the first *visible* layer (which would
      // make paint land on the wrong layer, or nowhere if all are hidden).
      expect(resource.getFirstLayerId()).toBe('background')
      // The visible-only query is unchanged — UI uses it for the layer list.
      expect(resource.getAvailableLayerIds()).toStrictEqual(['ground'])
    })

    await it('lists a layer whose descriptor has NO visible key (absent = visible)', async () => {
      // This used to filter truthily: such a layer rendered on screen
      // and could be toggled via `Engine.setLayerVisible`, but never
      // appeared in the picker. `services/layer-visibility.ts` owns the
      // absent-is-visible default and every reader must use it.
      const resource = new MapResource('maps/main.json', { headless: true })
      const withData = resource as unknown as { _mapData: unknown }
      withData._mapData = {
        layers: [
          { id: 'legacy', name: 'Legacy' },
          { id: 'ground', visible: true },
          { id: 'hidden', visible: false },
        ],
      }
      expect(resource.getAvailableLayerIds()).toStrictEqual(['legacy', 'ground'])
    })

    await it('returns null when the map has no layers', async () => {
      const resource = new MapResource('maps/empty.json', { headless: true })
      const withData = resource as unknown as { _mapData: unknown }
      withData._mapData = { layers: [] }
      expect(resource.getFirstLayerId()).toBe(null)
    })
  })
}
