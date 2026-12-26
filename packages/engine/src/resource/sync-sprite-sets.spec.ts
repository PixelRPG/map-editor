/** A sheet that comes to a project, or leaves it, while a map of it is open. */

import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData } from '../types/data/index.ts'
import { GameProjectResource } from './GameProjectResource.ts'
import { MapResource } from './MapResource.ts'
import { SpriteSetResource } from './SpriteSetResource.ts'

const ref = (id: string) => ({ id, path: `./spritesets/${id}.json`, type: 'spriteset' as const, firstGid: 1 })

function project(...ids: string[]) {
  const data = { spriteSets: ids.map(ref) } as unknown as GameProjectData
  const resource = new GameProjectResource('/none/game-project.json')
  Object.assign(resource, { data })
  for (const id of ids) resource.spriteSets.set(id, new SpriteSetResource(`/none/${id}.json`))
  const map = new MapResource('/none/maps/m.json', { preloadedSpriteSets: resource.spriteSets })
  const mapData = { spriteSets: [] } as unknown as MapData
  Object.assign(map, { _mapData: mapData })
  resource.maps.set('m', map)
  return { data, resource, map, mapData }
}

/** Files are not what this is about: a sheet called `broken` does not load, every other one does. */
async function withoutFiles<T>(run: () => Promise<T>): Promise<T> {
  const load = SpriteSetResource.prototype.load
  SpriteSetResource.prototype.load = async function (this: SpriteSetResource) {
    if (JSON.stringify(this).includes('broken')) throw new Error('no such file')
    return undefined as never
  }
  try {
    return await run()
  } finally {
    SpriteSetResource.prototype.load = load
  }
}

export default async () => {
  await describe('GameProjectResource.addMap', async () => {
    await it('has a new map at once, with its sheets, and a copy of what it was given', async () => {
      const { data, resource } = project('ground')
      data.maps = ['new', 'm'].map((id) => ({ id, path: `./maps/${id}.json`, type: 'map' as const }))
      const layers = [{ id: 'l', name: 'Ground', visible: true, sprites: [] }]
      const size = { columns: 2, rows: 2, tileWidth: 16, tileHeight: 16 }
      const mapData = { id: 'new', name: 'New', version: '1', ...size, layers, spriteSets: [ref('ground')] } as MapData
      resource.addMap(mapData)
      layers[0].name = 'Painted since'
      const map = resource.maps.get('new')
      expect(map?.mapData.layers[0].name).toBe('Ground')
      expect(map?.getAllSpriteSetResources().get('ground')).toBe(resource.spriteSets.get('ground'))
      expect([...resource.maps.keys()]).toStrictEqual(['new', 'm'])
      // Nothing is read: there is no such file.
      expect(await resource.loadMap('new')).toBe(map)
    })

    await it('takes none that the project does not name', async () => {
      const { data, resource } = project()
      data.maps = []
      expect(() => resource.addMap({ id: 'new' } as MapData)).toThrow()
    })
  })

  await describe('GameProjectResource.syncSpriteSets', async () => {
    await it('loads a new sheet for things and for the map that paints with it', async () => {
      await withoutFiles(async () => {
        const { data, resource, map, mapData } = project('ground')
        expect(await resource.syncSpriteSets()).toBe(false)
        data.spriteSets.push(ref('plum'))
        expect(await resource.syncSpriteSets()).toBe(true)
        expect(map.getSpriteSetResource('plum')).toBeDefined()
        expect([...map.getAllSpriteSetResources().keys()]).toStrictEqual([])
        mapData.spriteSets?.push(ref('plum'))
        expect(await resource.syncSpriteSets()).toBe(true)
        expect([...map.getAllSpriteSetResources().keys()]).toStrictEqual(['plum'])
        expect(await resource.syncSpriteSets()).toBe(false)
      })
    })

    await it('forgets a sheet that was taken out', async () => {
      const { data, resource } = project('ground', 'plum')
      data.spriteSets.pop()
      expect(await resource.syncSpriteSets()).toBe(true)
      expect([...resource.spriteSets.keys()]).toStrictEqual(['ground'])
    })

    await it('keeps the others when one does not load', async () => {
      await withoutFiles(async () => {
        const { data, resource } = project('ground')
        data.spriteSets.push(ref('broken'), ref('plum'))
        expect(await resource.syncSpriteSets()).toBe(true)
        expect([...resource.spriteSets.keys()]).toStrictEqual(['ground', 'plum'])
      })
    })
  })
}
