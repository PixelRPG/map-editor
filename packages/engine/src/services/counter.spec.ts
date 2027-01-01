import { describe, expect, it } from '@gjsify/unit'

import type { MapResource } from '../resource/MapResource.ts'
import { counterGroundOf, placesOverCounter } from './counter.ts'

const SPRITES = [
  { id: 1, solid: true },
  { id: 2, solid: true, tags: ['prop', 'table'] },
  { id: 3, tags: ['table'] },
  { id: 4, solid: true, tags: ['stall'] },
  { id: 5, solid: true, tags: ['shelf'] },
]
const TILES: Record<string, number> = { '#': 1, t: 2, r: 3, s: 4, b: 5 }

/**
 * From where one talks to `P`: `#` a wall, `t` a table, `s` a stall, `b` a shelf, `r` a table
 * one can walk over, as a rug. Small `p` stands in a wall.
 */
function places(...rows: string[]): string[] {
  const cells = rows.flatMap((row, y) => [...row].map((letter, x) => ({ letter, x, y })))
  const sprites = cells.flatMap(({ letter, x, y }) => {
    const spriteId = TILES[letter === 'p' ? '#' : letter]
    return spriteId ? [{ x, y, spriteSetId: 's', spriteId }] : []
  })
  const map = {
    mapData: { layers: [{ id: 'l', visible: true, sprites }] },
    tileMaps: () => [],
    getSpriteSetResource: () => ({ data: { sprites: SPRITES } }),
  } as unknown as MapResource
  const person = cells.find(({ letter }) => letter.toLowerCase() === 'p')
  if (!person) throw new Error('nobody there')
  return placesOverCounter({ tileX: person.x, tileY: person.y }, counterGroundOf(map)).map(
    ({ tileX, tileY, facing }) => `${tileX},${tileY} ${facing}`,
  )
}

export default async () => {
  await describe('from where one talks over a counter', async () => {
    await it('is straight across it, from every side that has one', async () => {
      expect(places('P', 't', '.')).toStrictEqual(['0,2 up'])
      expect(places('.sPt.')).toStrictEqual(['0,0 right', '4,0 left'])
      expect(places('.', 't', 'P')).toStrictEqual(['0,0 down'])
    })

    await it('is over two tiles and not over three', async () => {
      expect(places('P', 't', 's', '.')).toStrictEqual(['0,3 up'])
      expect(places('P', 't', 't', 't', '.')).toStrictEqual([])
    })

    await it('is nowhere over what is no counter, or no wall, or has something else behind it', async () => {
      for (const between of ['#', 'b', 'r', '.'])
        expect([between, ...places('P', between, '.')]).toStrictEqual([between])
      expect(places('P', 't', '#', '.')).toStrictEqual([])
      expect(places('P', '.', 't', '.')).toStrictEqual([])
    })

    await it('is nowhere for whoever stands in a wall', async () => {
      expect(places('p', 't', '.')).toStrictEqual([])
    })
  })
}
