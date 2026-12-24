/**
 * The pure way of a walk. That it is the way `MoveRouteSystem` takes is
 * held by that system's spec.
 */

import { describe, expect, it } from '@gjsify/unit'

import type { Facing } from '../types/data/Facing.ts'
import { MOVE_ROUTE_MAX_MS, type MoveStep } from '../types/data/move-route.ts'
import { missedStops, traceWalk, type WalkPath } from './move-route-path.ts'

const walk = (dir: Facing, tiles: number): MoveStep => ({ kind: 'walk', dir, tiles })
const open = () => true
const start = { tileX: 5, tileY: 5 }

const tiles = (path: WalkPath) => path.tiles.map((t) => `${t.tileX},${t.tileY}`)
const cuts = (path: WalkPath) => path.cuts.map((c) => `${c.tileX},${c.tileY} ${c.dir}`)

export default async () => {
  await describe('traceWalk', async () => {
    await it('goes each direction tile by tile', async () => {
      const ends: Record<Facing, string> = { up: '5,3', down: '5,7', left: '3,5', right: '7,5' }
      for (const dir of ['up', 'down', 'left', 'right'] as const) {
        const path = traceWalk(start, [walk(dir, 2)], open, 100)
        expect(tiles(path).length).toBe(3)
        expect(tiles(path)[2]).toBe(ends[dir])
        expect(path.cuts.length).toBe(0)
      }
    })

    await it('stays put without steps, and through turns and pauses', async () => {
      expect(tiles(traceWalk(start, [], open, 100))).toStrictEqual(['5,5'])
      const path = traceWalk(
        start,
        [
          { kind: 'face', dir: 'up' },
          { kind: 'pause', ms: 500 },
        ],
        open,
        100,
      )
      expect(tiles(path)).toStrictEqual(['5,5'])
      expect(path.cuts.length).toBe(0)
    })

    await it('cuts the blocked step and goes on with the next one', async () => {
      const path = traceWalk(start, [walk('right', 4), walk('down', 1)], (x) => x < 7, 100)
      expect(tiles(path)).toStrictEqual(['5,5', '6,5', '6,6'])
      expect(cuts(path)).toStrictEqual(['6,5 right'])
    })

    await it('ends the way where the time runs out, in a walk or in a pause', async () => {
      const slow = traceWalk(start, [walk('right', 20), walk('down', 20)], open, 1000)
      expect(tiles(slow).length).toBe(MOVE_ROUTE_MAX_MS / 1000 + 1)
      expect(cuts(slow)).toStrictEqual(['25,15 down'])

      const waiting = traceWalk(
        start,
        [walk('right', 1), { kind: 'pause', ms: MOVE_ROUTE_MAX_MS }, walk('up', 1)],
        open,
        100,
      )
      expect(tiles(waiting)).toStrictEqual(['5,5', '6,5'])
      expect(cuts(waiting)).toStrictEqual(['6,5 up'])
    })
  })

  await describe('missedStops', async () => {
    const at = (tileX: number, tileY: number) => ({ tileX, tileY })
    const missed = (stops: ReturnType<typeof at>[], ...walls: string[]) => [
      ...missedStops(start, stops, (x, y) => !walls.includes(`${x},${y}`)),
    ]

    await it('misses none on open ground, and none of no stops', async () => {
      expect(missed([at(8, 5), at(8, 8), at(5, 8)])).toStrictEqual([])
      expect(missed([])).toStrictEqual([])
      expect(missed([at(5, 5)])).toStrictEqual([])
    })

    await it('misses one in a wall and one behind it, and goes on to the next from there', async () => {
      expect(missed([at(7, 5)], '7,5')).toStrictEqual([0])
      expect(missed([at(8, 5), at(5, 8)], '7,5')).toStrictEqual([0])
    })

    await it('goes by the shorter way when the longer one is blocked', async () => {
      expect(missed([at(8, 6)], '6,5')).toStrictEqual([])
    })

    await it('finds the first stop missed that only the way back does not reach', async () => {
      expect(missed([at(5, 5), at(8, 5), at(8, 8), at(5, 8)], '5,7')).toStrictEqual([0])
    })

    await it('ends for a stop on half a tile, which nobody ever stands on', async () => {
      let asked = 0
      const stops = missedStops(start, [at(7.5, 5), at(5, 6)], () => {
        if (++asked > 1000) throw new Error('goes on for ever')
        return true
      })
      expect(stops.has(0)).toBe(true)
    })
  })
}
