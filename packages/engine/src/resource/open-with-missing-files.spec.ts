/** A game opens without the files that are gone or broken, and nothing of what they held is lost. */

import { describe, expect, it } from '@gjsify/unit'
import { MapFormat } from '../format/MapFormat.ts'
import type { SpriteSetData } from '../types/data/index.ts'
import { GameProjectResource } from './GameProjectResource.ts'
import { ProjectFileError } from './project-file.error.ts'
import type { SpriteSetResource } from './SpriteSetResource.ts'

const sheet = (id: string, name: string) => ({
  version: '1.0.0',
  id,
  name,
  spriteWidth: 16,
  spriteHeight: 16,
  columns: 2,
  rows: 1,
  sprites: [
    { id: 0, col: 0, row: 0 },
    { id: 1, col: 1, row: 0, solid: true },
  ],
})

/** `drawings` is named by the garden only, as after the sheet was taken out of the project. */
const GARDEN = {
  version: '1.0.0',
  id: 'garden',
  name: 'Garden',
  tileWidth: 16,
  tileHeight: 16,
  columns: 3,
  rows: 1,
  spriteSets: [
    { id: 'drawings', path: '../spritesets/drawings.json', type: 'spriteset', firstGid: 1 },
    { id: 'grass', path: '../spritesets/grass.json', type: 'spriteset' },
  ],
  layers: [
    {
      id: 'ground',
      name: 'Ground',
      type: 'tile',
      visible: true,
      sprites: [
        { x: 0, y: 0, spriteSetId: 'grass', spriteId: 0 },
        { x: 1, y: 0, spriteSetId: 'drawings', spriteId: 1 },
        { x: 2, y: 0, spriteSetId: 'drawings', spriteId: 0 },
      ],
    },
  ],
}
const files = (): Record<string, unknown> => ({
  'game-project.json': {
    version: '1.0.0',
    id: 'game',
    name: 'Game',
    startup: { initialMapId: 'hills' },
    maps: ['hills', 'garden'].map((id) => ({ id, name: `The ${id}`, path: `./maps/${id}.json`, type: 'map' })),
    spriteSets: [{ id: 'grass', path: './spritesets/grass.json', type: 'spriteset', firstGid: 1 }],
  },
  'hills.json': {
    ...GARDEN,
    id: 'hills',
    name: 'Hills',
    spriteSets: [],
    layers: [{ ...GARDEN.layers[0], sprites: [] }],
  },
  'garden.json': GARDEN,
  'grass.json': sheet('grass', 'Grass'),
  'drawings.json': sheet('drawings', 'Drawings'),
})

/** Node's `fetch` reads no files: `disk` is what is there. A text is one that does not parse. */
async function withDisk<T>(disk: Record<string, unknown>, run: () => Promise<T>): Promise<T> {
  const fetch = globalThis.fetch
  globalThis.fetch = (async (url: string) => {
    const file = disk[String(url).split('/').pop() ?? '']
    if (file === undefined) return new Response('', { status: 404 })
    return new Response(typeof file === 'string' ? file : JSON.stringify(file))
  }) as typeof fetch
  try {
    return await run()
  } finally {
    globalThis.fetch = fetch
  }
}

const open = async () => {
  const resource = new GameProjectResource('/game/game-project.json', { headless: true, preloadAllMaps: true })
  await resource.load()
  return resource
}
/** What a save of the garden writes, after it was open for painting. */
const saved = (resource: GameProjectResource) => {
  const map = resource.getMapResource('garden')
  if (!map) throw new Error('no garden')
  map.openForData()
  map.releaseTileMaps()
  return JSON.parse(MapFormat.serialize(map.mapData))
}
const solidity = (set: SpriteSetResource | undefined) => (set?.data as SpriteSetData | undefined)?.sprites[1].solid

export default async () => {
  await describe('a game with a sheet that names a wrong picture', async () => {
    const pieces = [
      { col: 0, row: 0, columns: 1, rows: 0 },
      { col: 1, row: 0, columns: 1, rows: 1 },
    ]

    await it('opens with all the tiles and the other pictures, and says which one it was, and which building', async () => {
      const name = 'Drawings'
      const buildings = [{ name: 'Hut' }]
      await withDisk({ ...files(), 'drawings.json': { ...sheet('drawings', name), pieces, buildings } }, async () => {
        const resource = await open()
        expect(resource.missingPictures().map(({ spriteSetId }) => spriteSetId)).toStrictEqual([])
        const drawings = resource.getMapResource('garden')?.getSpriteSetResource('drawings')
        expect(drawings?.data.pieces).toStrictEqual([pieces[1]])
        expect(solidity(drawings)).toBe(true)
        expect(resource.unreadOnSheets()).toStrictEqual([
          {
            spriteSetId: 'drawings',
            name,
            pieces: [{ index: 0, at: { col: 0, row: 0 }, piece: pieces[0] }],
            buildings: [{ index: 0, name: 'Hut' }],
          },
        ])
      })
    })

    await it('is not read at all when its pictures are no list', async () => {
      await withDisk({ ...files(), 'grass.json': { ...sheet('grass', 'Grass'), pieces: {} } }, async () => {
        const resource = await open()
        expect(resource.missingPictures().map(({ spriteSetId }) => spriteSetId)).toStrictEqual(['grass'])
      })
    })
  })

  await describe('a game whose sheet is gone', async () => {
    for (const broken of [undefined, '{ "version": ']) {
      await it(`opens, and says which one: ${broken === undefined ? 'no file' : 'half a file'}`, async () => {
        const disk = { ...files(), 'drawings.json': broken }
        await withDisk(disk, async () => {
          const resource = await open()
          expect([...resource.maps.keys()]).toStrictEqual(['hills', 'garden'])
          expect(resource.missingPictures()).toStrictEqual([
            { spriteSetId: 'drawings', name: 'drawings', file: 'drawings.json' },
          ])
        })
      })
    }

    await it('keeps every cell through a save, and has its pictures again when the file is back', async () => {
      const disk = files()
      const { 'drawings.json': drawings } = disk
      delete disk['drawings.json']
      await withDisk(disk, async () => {
        const resource = await open()
        expect(saved(resource)).toStrictEqual(GARDEN)
        expect(await resource.retryMissingPictures()).toBe(false)
        disk['garden.json'] = saved(resource)
        disk['drawings.json'] = drawings
        expect(await resource.retryMissingPictures()).toBe(true)
        expect(resource.missingPictures()).toStrictEqual([])
        expect(solidity(resource.getMapResource('garden')?.getSpriteSetResource('drawings'))).toBe(true)
        const again = await open()
        expect(again.missingPictures()).toStrictEqual([])
        expect(again.getMapResource('garden')?.mapData.layers).toStrictEqual(GARDEN.layers as never)
      })
    })

    await it('opens too when the project lists the sheet, and finds it again', async () => {
      const disk = files()
      const { 'grass.json': grass } = disk
      delete disk['grass.json']
      await withDisk(disk, async () => {
        const resource = await open()
        expect(resource.missingPictures().map(({ spriteSetId }) => spriteSetId)).toStrictEqual(['grass'])
        expect(resource.data.spriteSets.length).toBe(1)
        disk['grass.json'] = grass
        expect(await resource.retryMissingPictures()).toBe(true)
        expect(resource.missingPictures()).toStrictEqual([])
        expect(resource.getMapResource('garden')?.getAllSpriteSetResources().has('grass')).toBe(true)
      })
    })
  })

  await describe('the maps of a game', async () => {
    await it('stand in the order of the project, also one that was deleted and is back', async () => {
      await withDisk(files(), async () => {
        const resource = await open()
        resource.maps.delete('hills')
        await resource.loadMap('hills')
        expect([...resource.maps.keys()]).toStrictEqual(['hills', 'garden'])
      })
    })
  })

  await describe('a map with a part from a newer app', async () => {
    const newer = { ...GARDEN, zones: [{ id: 'pond', name: 'Pond', shape: 'circle' }] }

    await it('opens without it and is written with it', async () => {
      await withDisk({ ...files(), 'garden.json': newer }, async () => {
        const resource = await open()
        expect(resource.missingMaps()).toStrictEqual([])
        expect(resource.getMapResource('garden')?.mapData.zones).toStrictEqual([])
        expect(saved(resource).zones).toStrictEqual(newer.zones)
      })
    })

    await it('is taken in from a friend', async () => {
      await withDisk(files(), async () => {
        const resource = await open()
        resource.addMap(newer as never)
        expect(saved(resource).zones).toStrictEqual(newer.zones)
      })
    })
  })

  await describe('a game with a map that does not read', async () => {
    for (const id of ['hills', 'garden']) {
      await it(`opens the others and names it: ${id}`, async () => {
        await withDisk({ ...files(), [`${id}.json`]: undefined }, async () => {
          const resource = await open()
          expect(resource.maps.size).toBe(1)
          expect(resource.data.maps.length).toBe(2)
          expect(resource.missingMaps()).toStrictEqual([{ mapId: id, name: `The ${id}`, file: `${id}.json` }])
          // Who wants to show it is told.
          const error = await resource.loadMap(id).catch((cause: unknown) => cause)
          expect(error instanceof ProjectFileError).toBe(true)
        })
      })
    }
  })
}
