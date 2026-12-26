/** Without a spawn point the map alone says where the hero begins, so the game begins there for everybody. */

import { describe, expect, it } from '@gjsify/unit'
import { Scene } from 'excalibur'

import { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import type { TileCoord } from './actor-tile.ts'
import { startTile } from './start-tile.ts'

const SET = 'tiles'
const TILES: Record<string, number> = { '.': 1, '#': 2, '~': 3 }

/** One character per tile: `.` ground, `#` a wall, `~` water that is no wall, a space where nothing is painted. */
function mapOf(...rows: string[]): MapResource {
  const spriteSet = {
    data: {
      id: SET,
      sprites: [
        { id: 1, solid: false },
        { id: 2, solid: true },
        { id: 3, solid: false, tileProperties: { walkable: true, surface: 'water' } },
      ],
    },
    sprites: {},
    animations: {},
  } as unknown as SpriteSetResource
  const mapResource = new MapResource('maps/start.json', { headless: true })
  const internals = mapResource as unknown as {
    _mapData: unknown
    spriteSetResources: Map<string, SpriteSetResource>
  }
  internals.spriteSetResources = new Map([[SET, spriteSet]])
  const sprites = rows.flatMap((row, y) =>
    [...row].flatMap((tile, x) => (tile === ' ' ? [] : [{ x, y, spriteSetId: SET, spriteId: TILES[tile] }])),
  )
  internals._mapData = {
    ...{ id: 'start', name: 'start', columns: rows[0].length, rows: rows.length, tileWidth: 16, tileHeight: 16 },
    spriteSets: [{ id: SET, path: 'spritesets/tiles.json' }],
    layers: [{ id: 'ground', name: 'Ground', visible: true, plane: 'ground', sprites }],
  }
  mapResource.addToScene(new Scene())
  return mapResource
}

const start = (rows: string[], taken: TileCoord[] = [], isSeen?: (tile: TileCoord) => boolean) => {
  const isTaken = (at: TileCoord) => taken.some((tile) => tile.tileX === at.tileX && tile.tileY === at.tileY)
  const { tileX, tileY } = startTile(mapOf(...rows), isTaken, isSeen)
  return [tileX, tileY]
}

export default async () => {
  await describe('startTile', async () => {
    await it('is the middle of the map', async () => {
      expect(start(['.....', '.....', '.....'])).toStrictEqual([2, 1])
      expect(start(['....', '....'])).toStrictEqual([2, 1])
    })

    await it('is never a wall and never water, but the nearest tile to the middle that is neither', async () => {
      expect(start(['.....', '..#..', '.....'])).toStrictEqual([2, 0])
      expect(start(['~~~~~', '~~~~.', '~~~~~'])).toStrictEqual([4, 1])
      expect(start(['#####', '~~#~~', '.####'])).toStrictEqual([0, 2])
    })

    await it('leaves alone where a thing stands', async () => {
      expect(start(['...', '...', '...'], [{ tileX: 1, tileY: 1 }])).toStrictEqual([1, 0])
    })

    await it('is where no enemy sees the hero, and the middle when they see it all', async () => {
      const rows = ['.....', '.....', '.....']
      expect(start(rows, [], ({ tileX }) => tileX > 0)).toStrictEqual([0, 1])
      expect(start(rows, [], () => true)).toStrictEqual([2, 1])
      // Seen on some ground is better than unseen where there is none.
      expect(start(['. ...'], [], ({ tileX }) => tileX > 1)).toStrictEqual([0, 0])
      expect(start(['  ...'], [], ({ tileX }) => tileX > 1)).toStrictEqual([2, 0])
    })

    await it('prefers some ground to a hole, and takes a hole when there is nothing else', async () => {
      expect(start(['.    ', '     ', '     '])).toStrictEqual([0, 0])
      expect(start(['###', '# #', '###'])).toStrictEqual([1, 1])
    })

    await it('is the middle when the whole map is in the way', async () => {
      expect(start(['###', '###', '###'])).toStrictEqual([1, 1])
    })
  })
}
