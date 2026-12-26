import { describe, expect, it } from '@gjsify/unit'

import { TERRAIN_MASKS, terrainMaskAt } from '../resource/terrain.ts'
import type { MapData, SpriteDataMap, TerrainData } from '../types/data/index.ts'
import type { MapBounds } from './map-bounds.ts'
import { continuedGround } from './map-continue.ts'
import { unpackTiles } from './map-cut.ts'
import { terrainCatalogOf } from './terrain-catalog.ts'

const GRASS = 1
const BRIDGE = 2
const WAVES = 3
/** The tile for a mask is `first + mask`, so a test can read which one was laid. */
const terrain = (id: string, first: number, more: Partial<TerrainData> = {}): TerrainData => ({
  id,
  name: id,
  tiles: Object.fromEntries(TERRAIN_MASKS.map((mask) => [String(mask), first + mask])),
  ...more,
})
const water = terrain('water', 1000, { members: [WAVES] })
const path = terrain('path', 2000, { overlay: true })
const catalog = terrainCatalogOf([['sheet', { terrains: [water, path] }]])
const fill = { layerId: 'ground', sprite: { spriteSetId: 'sheet', spriteId: GRASS } }

/** A map from rows of letters: `~` water, `w` plain waves, `#` a path on grass, `=` a bridge, `.` grass. */
function drawn(...rows: string[]): MapData {
  const bounds = { columns: rows[0].length, rows: rows.length }
  const is = (letters: string) => (x: number, y: number) => letters.includes(rows[y]?.[x] ?? ' ')
  const piece = (letters: string, first: number, x: number, y: number) =>
    first + terrainMaskAt(x, y, is(letters), bounds)
  const sprites = rows.flatMap((row, y) =>
    [...row].flatMap((letter, x): SpriteDataMap[] => {
      const at = (spriteId: number) => ({ x, y, spriteSetId: 'sheet', spriteId })
      if (letter === '~') return [at(piece('~w', 1000, x, y))]
      if (letter === 'w') return [at(WAVES)]
      if (letter === '#') return [at(GRASS), at(piece('#', 2000, x, y))]
      return [at(letter === '=' ? BRIDGE : GRASS)]
    }),
  )
  const layers = [{ id: 'ground', name: 'Ground', visible: true, sprites }]
  return { id: 'm', name: 'M', version: '1.0.0', ...bounds, tileWidth: 16, tileHeight: 16, spriteSets: [], layers }
}

/** What is new with these edges, by cell; cells that get the floor are not in it. */
function added(map: MapData, to: MapBounds): Record<string, number[]> {
  const ground = continuedGround(map, fill, to, catalog)
  const cells = ground ? [...unpackTiles(ground)] : []
  return Object.fromEntries(cells.map(({ x, y, stack }) => [`${x},${y}`, stack.map(({ spriteId }) => spriteId)]))
}

export default async () => {
  await describe('the ground of a new strip of map', async () => {
    await it('is water beside water, with the shore where the meadow goes on', async () => {
      const map = drawn('..', '.~', '.~')
      // The shore is north of the water, and the meadow has none.
      const shore = 1000 + terrainMaskAt(2, 1, (_x, y) => y >= 1)
      expect(added(map, { columns: 4, rows: 3 })).toStrictEqual({
        '2,1': [shore],
        '3,1': [shore],
        '2,2': [1255],
        '3,2': [1255],
      })
    })

    await it('draws a path on, over the meadow, as wide as it was', async () => {
      const straight = 2000 + terrainMaskAt(0, 0, (_x, y) => y === 0)
      expect(added(drawn('...', '##.', '...'), { columns: 4, rows: 3, origin: { x: -1, y: 0 } })).toStrictEqual({
        '-1,1': [GRASS, straight],
      })
    })

    await it('keeps the kind of plain water that lies there', async () => {
      expect(added(drawn('ww', 'ww'), { columns: 2, rows: 3 })).toStrictEqual({ '0,2': [WAVES], '1,2': [WAVES] })
    })

    await it('fills the corner between two new strips from the corner', async () => {
      const cells = added(drawn('..', '.w'), { columns: 3, rows: 3 })
      expect(cells['2,2']).toStrictEqual([WAVES])
      expect(cells['0,2']).toBe(undefined)
    })

    await it('takes what lies beside a bridge, not a second bridge', async () => {
      const cells = added(drawn('.w', '.=', '.w'), { columns: 3, rows: 3 })
      expect(Object.keys(cells)).toStrictEqual(['2,0', '2,1', '2,2'])
      expect(cells['2,1']).toStrictEqual([WAVES])
    })

    await it('is the floor where the edge says nothing', async () => {
      expect(continuedGround(drawn('.=', '.='), fill, { columns: 3, rows: 2 }, catalog)).toBe(null)
      expect(continuedGround(drawn('~.', '~.'), fill, { columns: 3, rows: 2 }, catalog)).toBe(null)
    })
  })
}
