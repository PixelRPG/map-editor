import { describe, expect, it } from '@gjsify/unit'
import { MapResource } from './MapResource.ts'
import type { MapData } from '../types/data/index.ts'
import type { SpriteSetResource } from './SpriteSetResource.ts'

export default async () => {
  await describe('MapResource.getSpriteSetResource', async () => {
    await it('falls back to the pre-loaded project-level sets', async () => {
      // Character appearance sheets (e.g. the hero's) live on the
      // project but are not referenced by any map JSON — without the
      // fallback a placed Cast NPC could never resolve its sheet and
      // rendered the diamond marker instead of its sprite.
      const child = { data: { id: 'people-child' } } as unknown as SpriteSetResource
      const resource = new MapResource('maps/main.json', {
        headless: true,
        preloadedSpriteSets: new Map([['people-child', child]]),
      })
      expect(resource.getSpriteSetResource('people-child')).toBe(child)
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

  await describe('the tiles of a map that are made bit by bit', async () => {
    const sprites = Array.from({ length: 200 }, (_, i) => ({
      x: i % 20,
      y: Math.floor(i / 20),
      spriteSetId: 'ground',
      spriteId: 0,
      solid: i % 3 === 0,
    }))
    const make = async () => {
      const map = new MapResource('/none/maps/cave.json', {
        headless: true,
        mapData: {
          version: '1.0.0',
          id: 'cave',
          name: 'Cave',
          columns: 20,
          rows: 10,
          tileWidth: 16,
          tileHeight: 16,
          layers: [{ id: 'floor', name: 'Floor', visible: true, plane: 'ground', sprites: structuredClone(sprites) }],
          spriteSets: [],
        } as unknown as MapData,
      })
      await map.load()
      return map
    }
    const walls = (map: MapResource) =>
      sprites.map(({ x, y }) => map.getTileMapForPlane('ground')?.getTile(x, y)?.isSolid ?? null)

    await it('are not there before all of them are, and then the same as those made at once', async () => {
      const [whole, bits] = [await make(), await make()]
      whole.ensureTileMaps()
      let count = 0
      for (const _ of bits.tileMapsInBits()) {
        count++
        expect(bits.getTileMapForPlane('ground')).toBe(undefined)
      }
      expect(count > 5).toBe(true)
      expect(walls(bits)).toStrictEqual(walls(whole))
      expect(bits.tilesOf('ground').length).toBe(200)
    })

    await it('are made anew when somebody changed the map meanwhile', async () => {
      const map = await make()
      const making = map.tileMapsInBits()
      for (let i = 0; i < 6; i++) making.next()
      map.openForData()
      map.releaseTileMaps()
      map.mapData.layers[0].sprites = [{ x: 1, y: 0, spriteSetId: 'ground', spriteId: 0, solid: true }]
      while (!making.next().done);
      expect(walls(map).slice(0, 4)).toStrictEqual([false, true, false, false])
    })

    await it('are left alone when somebody made them meanwhile', async () => {
      const map = await make()
      const making = map.tileMapsInBits()
      making.next()
      map.ensureTileMaps()
      const ground = map.getTileMapForPlane('ground')
      while (!making.next().done);
      expect(ground !== undefined && map.getTileMapForPlane('ground') === ground).toBe(true)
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
    })

    await it('returns null when the map has no layers', async () => {
      const resource = new MapResource('maps/empty.json', { headless: true })
      const withData = resource as unknown as { _mapData: unknown }
      withData._mapData = { layers: [] }
      expect(resource.getFirstLayerId()).toBe(null)
    })
  })
}
