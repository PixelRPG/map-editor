import { describe, expect, it } from '@gjsify/unit'
import { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import type { MapData } from '../types/data/index.ts'
import { blockedTiles, collisionsAt } from './blocked-tiles.ts'

const FREE = 1
const WALL = 2
const TRUNK = 3
const TABLE = 4

/** A map of two layers on two planes that no scene has shown. */
function closedMap(
  sprites: readonly (readonly [x: number, y: number, spriteId: number, solid?: boolean])[],
): MapResource {
  const map = new MapResource('maps/field.json', { headless: true })
  const shape = { type: 'rectangle', x: 4, y: 8, width: 8, height: 8 }
  const set = {
    data: {
      id: 's',
      sprites: [
        { id: FREE, solid: false },
        { id: WALL, solid: true },
        { id: TRUNK, solid: true, colliders: [shape] },
        { id: TABLE, solid: true, tags: ['wood', 'table'] },
      ],
    },
    sprites: {},
    animations: {},
  } as unknown as SpriteSetResource
  const internals = map as unknown as { _mapData: MapData; spriteSetResources: Map<string, SpriteSetResource> }
  internals.spriteSetResources = new Map([['s', set]])
  const at = (ids: readonly number[]) =>
    sprites.flatMap(([x, y, spriteId, solid]) =>
      ids.includes(spriteId) ? [{ x, y, spriteSetId: 's', spriteId, ...(solid !== undefined && { solid }) }] : [],
    )
  internals._mapData = {
    id: 'field',
    name: 'field',
    columns: 8,
    rows: 8,
    tileWidth: 16,
    tileHeight: 16,
    spriteSets: [],
    layers: [
      { id: 'ground', name: 'Ground', type: 'tile', visible: true, plane: 'ground', sprites: at([FREE]) },
      { id: 'over', name: 'Over', type: 'tile', visible: true, plane: 'overlay', sprites: at([WALL, TRUNK, TABLE]) },
    ],
  } as unknown as MapData
  return map
}

const tiles = [1, 2, 3, 4].map((tileX) => ({ tileX, tileY: 1 }))

export default async () => {
  await describe('what is painted in the way', async () => {
    const painted = [
      [1, 1, FREE],
      [2, 1, WALL],
      [3, 1, TRUNK],
      [2, 1, FREE],
      [4, 1, WALL, false],
      [7, 7, WALL],
    ] as const

    await it('is a counter where a tile with that word blocks the way', async () => {
      const map = closedMap([
        [1, 1, TABLE],
        [2, 1, TABLE, false],
        [3, 1, WALL],
      ])
      expect([...collisionsAt(map, tiles)].map(([key, { isCounter }]) => [key, !!isCounter])).toStrictEqual([
        ['1,1', true],
        ['2,1', false],
        ['3,1', false],
        ['4,1', false],
      ])
    })

    await it('is read off a map nobody has opened, and says how much of the tile', async () => {
      expect([...blockedTiles(closedMap(painted), tiles)]).toStrictEqual([
        ['2,1', 'whole'],
        ['3,1', 'part'],
      ])
    })

    await it('is the same once the map is open', async () => {
      const map = closedMap(painted)
      map.ensureTileMaps()
      expect([...blockedTiles(map, tiles)]).toStrictEqual([
        ['2,1', 'whole'],
        ['3,1', 'part'],
      ])
      map.mapData.layers[1].sprites = []
      expect(blockedTiles(map, tiles).size).toBe(2)
    })

    await it('looks at nothing when nothing is asked', async () => {
      expect(blockedTiles(closedMap(painted), []).size).toBe(0)
    })
  })
}
