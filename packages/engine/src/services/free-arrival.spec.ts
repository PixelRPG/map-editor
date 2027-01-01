import { describe, expect, it } from '@gjsify/unit'
import type { MapResource } from '../resource/MapResource.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { freeArrival } from './free-arrival.ts'

const LIBRARY = [
  { id: 'chest', name: 'Chest', components: [{ type: 'collision' }] },
  { id: 'trap', name: 'Trap', components: [{ type: 'trigger', on: 'walk-onto' }] },
] as unknown as EntityDefinition[]

/**
 * A map drawn with `#` for a wall, `|` for a trunk that leaves room beside it,
 * `^` for a treetop to walk under, `c` for a chest and `t` for something that goes off underfoot.
 */
function drawn(rows: readonly string[], origin?: { x: number; y: number }): MapResource {
  const [left, top] = [origin?.x ?? 0, origin?.y ?? 0]
  const cells = rows.flatMap((row, y) => [...row].map((is, x) => ({ is, x: x + left, y: y + top })))
  const mapData = {
    columns: rows[0].length,
    rows: rows.length,
    ...(origin && { origin }),
    layers: [
      {
        id: 'l',
        sprites: cells.flatMap(({ is, x, y }) =>
          is === '#' || is === '|' ? [{ x, y, spriteSetId: 's', spriteId: is === '#' ? 1 : 2 }] : [],
        ),
      },
      {
        id: 'above',
        plane: 'overlay',
        sprites: cells.flatMap(({ is, x, y }) => (is === '^' ? [{ x, y, spriteSetId: 's', spriteId: 3 }] : [])),
      },
    ],
    objectPlacements: cells.flatMap(({ is, x, y }) =>
      is === 'c' || is === 't'
        ? [{ id: `${is}${x},${y}`, layerId: 'l', tileX: x, tileY: y, defId: is === 'c' ? 'chest' : 'trap' }]
        : [],
    ),
  }
  const sprites = [
    { id: 1, solid: true },
    { id: 2, solid: true, colliders: [{ type: 'rectangle', x: 4, y: 0, width: 8, height: 16 }] },
  ]
  return {
    mapData,
    tileMaps: () => [],
    syncShadowToMapData: () => {},
    getSpriteSetResource: () => ({ data: { sprites } }),
  } as unknown as MapResource
}

export default async () => {
  await describe('where a hero can arrive', async () => {
    const FIELD = ['......', '.#|c..', '..t...', '......']

    await it('is the tile that was tapped wherever one can stand', async () => {
      const map = drawn(FIELD)
      for (const tile of [
        { x: 0, y: 0 },
        { x: 2, y: 1 },
      ])
        expect(freeArrival(map, LIBRARY, tile)).toStrictEqual(tile)
    })

    await it('is the nearest free one for a wall, a chest, and what would send them off again', async () => {
      const map = drawn(FIELD)
      expect(freeArrival(map, LIBRARY, { x: 1, y: 1 })).toStrictEqual({ x: 1, y: 0 })
      expect(freeArrival(map, LIBRARY, { x: 3, y: 1 })).toStrictEqual({ x: 3, y: 0 })
      expect(freeArrival(map, LIBRARY, { x: 2, y: 2 })).toStrictEqual({ x: 1, y: 2 })
      // The way back that lies there is about to go.
      expect(freeArrival(map, LIBRARY, { x: 2, y: 2 }, { without: 't2,2' })).toStrictEqual({ x: 2, y: 2 })
    })

    await it('is not a gap in the wood where they would be shut in', async () => {
      const wood = ['######', '..####', '######', '......', '......', '......']
      expect(freeArrival(drawn(wood), LIBRARY, { x: 0, y: 2 })).toStrictEqual({ x: 0, y: 3 })
      expect(freeArrival(drawn(wood), LIBRARY, { x: 0, y: 0 })).toStrictEqual({ x: 0, y: 3 })
      // With no other place a gap is better than a wall.
      expect(freeArrival(drawn(wood.slice(0, 3)), LIBRARY, { x: 0, y: 0 })).toStrictEqual({ x: 0, y: 1 })
      expect(freeArrival(drawn(['##']), LIBRARY, { x: 1, y: 0 })).toStrictEqual({ x: 1, y: 0 })
    })

    await it('is where one can see them, not under the treetops', async () => {
      const wood = ['######', '^^^^^^', '......', '......']
      expect(freeArrival(drawn(wood), LIBRARY, { x: 2, y: 0 })).toStrictEqual({ x: 2, y: 2 })
      // Whoever taps there wants it there, and in a wood without a clearing it cannot be helped.
      expect(freeArrival(drawn(wood), LIBRARY, { x: 2, y: 1 })).toStrictEqual({ x: 2, y: 1 })
      const thick = ['######', '^^^^^^', '^^^^^^']
      expect(freeArrival(drawn(thick), LIBRARY, { x: 2, y: 0 })).toStrictEqual({ x: 2, y: 1 })
    })

    await it('is found on a map that got room on its left', async () => {
      const map = drawn(['#...', '....', '....'], { x: -2, y: -1 })
      expect(freeArrival(map, LIBRARY, { x: -2, y: -1 })).toStrictEqual({ x: -1, y: -1 })
    })
  })
}
