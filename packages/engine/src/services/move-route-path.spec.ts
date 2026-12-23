/**
 * The pure way of a walk. That it is the way `MoveRouteSystem` takes is
 * held by that system's spec.
 */

import { describe, expect, it } from '@gjsify/unit'

import type { Facing } from '../types/data/Facing.ts'
import { MOVE_ROUTE_MAX_MS, type MoveStep } from '../types/data/move-route.ts'
import { traceWalk, type WalkPath } from './move-route-path.ts'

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
}
