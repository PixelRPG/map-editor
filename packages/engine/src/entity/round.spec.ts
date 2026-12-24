import { describe, expect, it } from '@gjsify/unit'
import type { NpcWaypoint } from '../components/index.ts'
import { roundStops, type StopGap, tapStop, walksRound, withRoundStops } from './round.ts'

const at = (tileX: number, tileY = 0): NpcWaypoint => ({ tileX, tileY })
const row = (stops: readonly NpcWaypoint[]) => stops.map(({ tileX }) => tileX)

/** Tap one tile of the first row after another. */
function tapAll(from: readonly NpcWaypoint[], ...tiles: number[]) {
  let now: { stops: readonly NpcWaypoint[]; gap: StopGap | null } = { stops: from, gap: null }
  for (const x of tiles) now = tapStop(now.stops, at(x), now.gap)
  return row(now.stops)
}

export default async () => {
  await describe('a tap while a round is drawn', async () => {
    await it('sets the next stop, and takes one away that is there', async () => {
      expect(tapAll([], 1, 2, 3)).toStrictEqual([1, 2, 3])
      expect(tapAll([], 1, 2, 3, 2)).toStrictEqual([1, 3])
    })

    await it('puts the next stop where one was just taken away, and the one after it last', async () => {
      expect(tapAll([at(1), at(2), at(3)], 2, 7)).toStrictEqual([1, 7, 3])
      expect(tapAll([at(1), at(2), at(3)], 2, 7, 8)).toStrictEqual([1, 7, 3, 8])
      expect(tapAll([at(1), at(2), at(3)], 1, 7)).toStrictEqual([7, 2, 3])
    })

    await it('forgets that place when an undo or somebody else changed the round meanwhile', async () => {
      const { gap } = tapStop([at(1), at(2), at(3)], at(2))
      expect(row(tapStop([at(1), at(2), at(3)], at(7), gap).stops)).toStrictEqual([1, 2, 3, 7])
      expect(row(tapStop([at(1), at(9)], at(7), gap).stops)).toStrictEqual([1, 9, 7])
    })

    await it('takes a tile away that is in the round twice', async () => {
      expect(tapAll([at(1), at(2), at(1)], 1)).toStrictEqual([2])
    })
  })

  await describe('a round as data', async () => {
    await it('is walked by a person whose route says so and by an enemy whose behaviour does', async () => {
      const route = { type: 'npc-route', behavior: 'route' }
      expect(walksRound([route])).toBe(true)
      expect(walksRound([{ ...route, behavior: 'wander' }])).toBe(false)
      expect(walksRound([{ type: 'hostile', behaviour: 'patrol' }])).toBe(true)
      expect(walksRound([{ type: 'hostile', behaviour: 'chase' }, route])).toBe(false)
      expect(walksRound([{ type: 'visual' }])).toBe(false)
    })

    await it('leaves everything but the stops as it is, and skips what is no stop', async () => {
      const route = {
        type: 'npc-route',
        behavior: 'route',
        facing: 'left',
        waypoints: [at(1), 'x', { tileX: 2 }, at(2.5)],
      }
      expect(row(roundStops([route]))).toStrictEqual([1])
      expect(withRoundStops([{ type: 'visual' }, route], [at(4)])).toStrictEqual([
        { type: 'visual' },
        { type: 'npc-route', behavior: 'route', facing: 'left', waypoints: [at(4)] },
      ])
      expect(withRoundStops([{ type: 'hostile' }], [at(4)])[1]).toStrictEqual({ type: 'npc-route', waypoints: [at(4)] })
    })
  })
}
