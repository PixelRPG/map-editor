import { describe, expect, it } from '@gjsify/unit'

import type { MapResource } from '../resource/MapResource.ts'
import { findWay, type WayRequest } from './walk-way.ts'

const TILE = 16

/**
 * A map in letters: `#` a wall, `~` water to swim, `D` a door, `H` where the
 * hero stands, `G` the goal. Gives the request for a way, and what is asked of it.
 */
function way(rows: readonly string[], more: Partial<WayRequest> = {}) {
  const at = (letter: string) => {
    const tileY = rows.findIndex((row) => row.includes(letter))
    return { tileX: rows[tileY]?.indexOf(letter) ?? -1, tileY }
  }
  const letter = (x: number, y: number) => rows[y]?.[x]
  const sprites = rows.flatMap((row, y) =>
    [...row].flatMap((one, x) => (one === '~' ? [{ x, y, spriteSetId: 'sea', spriteId: 1 }] : [])),
  )
  const size = { columns: rows[0].length, rows: rows.length, tileWidth: TILE, tileHeight: TILE }
  const map = {
    mapData: { ...size, layers: [{ id: 'ground', visible: true, sprites }] },
    isSwimming: true,
    getTileMapForLayer: () => undefined,
    getSpriteSetResource: () => ({ data: { sprites: [{ id: 1, tileProperties: { surface: 'water' } }] } }),
    getTileMapForPlane: () => ({
      getTile: (x: number, y: number) => ({ isSolid: letter(x, y) === '#', getColliders: () => [] }),
    }),
  } as unknown as MapResource
  const hero = at('H')
  const found = findWay({
    map,
    feet: { x: (hero.tileX + 0.5) * TILE, y: (hero.tileY + 0.5) * TILE, halfX: 5, halfY: 4 },
    goal: at('G'),
    isAvoided: (x, y) => letter(x, y) === 'D',
    ...more,
  })
  const corners = found.corners.map(({ x, y }) => [Math.floor(x / TILE), Math.floor(y / TILE)])
  return { corners, end: [found.end.tileX, found.end.tileY], arrives: found.arrives }
}

export default async () => {
  await describe('the way of a hero to a place', async () => {
    await it('is one straight line over free ground, and none where they stand', async () => {
      expect(way(['H....G'])).toStrictEqual({ corners: [[5, 0]], end: [5, 0], arrives: true })
      expect(way(['H...', '....', '....', '...G']).corners).toStrictEqual([[3, 3]])
      expect(way(['H.'], { goal: { tileX: 0, tileY: 0 } })).toStrictEqual({ corners: [], end: [0, 0], arrives: true })
    })

    await it('turns once and does not zigzag', async () => {
      const field = Array.from({ length: 9 }, () => '.........')
      const turns = field.flatMap((row, tileY) =>
        [...row].map((_, tileX) => way(['H........', ...field.slice(1)], { goal: { tileX, tileY } }).corners.length),
      )
      expect(Math.max(...turns)).toBe(2)
    })

    await it('goes on straight where that is as short', async () => {
      expect(way(['.....', 'H..#G']).corners).toStrictEqual([
        [1, 0],
        [4, 0],
        [4, 1],
      ])
    })

    await it('goes round a wall without touching its corner', async () => {
      expect(way(['H#G', '...']).corners).toStrictEqual([
        [0, 1],
        [2, 1],
        [2, 0],
      ])
    })

    await it('ends beside a goal nobody can stand on, and as near as one gets to one that is shut in', async () => {
      const wall = { goal: { tileX: 4, tileY: 0 } }
      expect(way(['H...#'], wall)).toStrictEqual({ corners: [[3, 0]], end: [3, 0], arrives: false })
      expect(way(['H..#.G'])).toStrictEqual({ corners: [[2, 0]], end: [2, 0], arrives: false })
    })

    await it('is there beside a thing', async () => {
      const thing = { goal: { tileX: 4, tileY: 0 }, beside: true }
      expect(way(['H...#'], thing)).toStrictEqual({ corners: [[3, 0]], end: [3, 0], arrives: true })
      expect(way(['...H#'], thing)).toStrictEqual({ corners: [], end: [3, 0], arrives: true })
    })

    await it('is there, too, where one talks to them over a counter, if that is nearer', async () => {
      const rows = ['H..', '##.', '##.', '.G.']
      const beside = { beside: true }
      const asWell = [{ tileX: 1, tileY: 0 }]
      expect(way(rows, beside).end).toStrictEqual([2, 3])
      expect(way(rows, { ...beside, asWell })).toStrictEqual({ corners: [[1, 0]], end: [1, 0], arrives: true })
      const near = ['#..', '##.', '##H', '.G.']
      expect(way(near, { ...beside, asWell }).end).toStrictEqual([2, 3])
    })

    await it('leads over no door, nor over its corner, unless that is the goal', async () => {
      expect(way(['H.D.G', '.....']).corners).toStrictEqual([
        [1, 1],
        [3, 1],
        [4, 0],
      ])
      expect(way(['H.D'], { goal: { tileX: 2, tileY: 0 } })).toMatchObject({ corners: [[2, 0]], arrives: true })
    })

    await it('takes the bridge near by, and swims where the way round is long', async () => {
      const near = way(['H~~G', '....'])
      expect(near.corners.some(([, y]) => y === 1)).toBe(true)
      const far = way(['H~G', '.#.', '.#.', '.#.', '.#.', '...'])
      expect(far.corners).toStrictEqual([[2, 0]])
    })

    await it('leads out of a wall the hero stands in, and into none again', async () => {
      const inWall = { feet: { x: 0.5 * TILE, y: 0.5 * TILE, halfX: 5, halfY: 4 }, goal: { tileX: 3, tileY: 0 } }
      expect(way(['###.'], { ...inWall, isInWall: true })).toMatchObject({ corners: [[3, 0]], arrives: true })
      expect(way(['###.'], inWall)).toMatchObject({ corners: [], arrives: false })
      expect(way(['#.#.'], { ...inWall, isInWall: true })).toMatchObject({ end: [1, 0], arrives: false })
    })

    await it('goes to the middle of a tile, but not to talk to somebody who is beside it already', async () => {
      const aside = { feet: { x: 0.6 * TILE, y: 0.5 * TILE, halfX: 5, halfY: 4 } }
      const here = { ...aside, goal: { tileX: 0, tileY: 0 } }
      expect(way(['H..'], here).corners).toStrictEqual([[0, 0]])
      expect(way(['H..'], { ...here, beside: true }).corners).toStrictEqual([])
    })

    await it('goes no further than thirty tiles', async () => {
      const long = `H${'.'.repeat(40)}G`
      expect(way([long])).toStrictEqual({ corners: [[30, 0]], end: [30, 0], arrives: false })
    })
  })
}
