import { conditionLeaves } from '@pixelrpg/engine'

import { doesIn } from './can-be-finished.ts'
import { isDoor } from './door-lock.ts'
import { type HeldGate, type Hold, holdsOf, MOST_GATES, tileOf, tilesBetween } from './held-gates.ts'
import type { ReachThing, ReachWorld } from './reach-world.ts'
import { nearTiles, walk } from './walk.ts'

/**
 * The doors one hero alone never gets through, for they are locked again as soon
 * as nobody stands on a plate. Unlike a gate, a door does not stay open for
 * somebody who stands in it, so it does not matter who else walks there.
 *
 * Whether anything else opens a door is asked of the walk: it does what every
 * plate does, only the door does not hear of it. So one that remembers that it was
 * opened, or whose flag something else sets, is none, and neither is one the
 * hero can use while they stand on the plate.
 */
export function* heldDoors(world: ReachWorld): Generator<void, HeldGate[]> {
  const holds = Map.groupBy(holdsOf(world), ({ flag }) => flag)
  const doors = world.things.filter((thing) => isCertain(thing) && [...holds.keys()].some(asksFor(world, thing)))
  if (doors.length === 0) return []
  const open = yield* walk(world, { goesOn: true })
  const found: HeldGate[] = []
  for (const door of doors.filter((one) => open.met.has(one) && !open.locked.has(one)).slice(0, MOST_GATES)) {
    const plates: ReachThing[] = []
    for (const [flag, own] of holds) {
      if (!asksFor(world, door)(flag)) continue
      const up = { door, flag, plates: new Set(own.map(({ plate }) => plate)) }
      const { met, locked } = yield* walk(world, { goesOn: true, up })
      if (met.has(door) && locked.has(door)) plates.push(nearest(own, door))
    }
    if (plates.length === 0 || plates.some((plate) => tilesBetween(plate, door) <= reachOf(door))) continue
    found.push({ gate: door, plate: plates[0], needs: new Set(plates.map(tileOf)).size + 1 })
  }
  return found
}

/** A door the hero goes to, always there and always at the same place. */
const isCertain = (thing: ReachThing): boolean =>
  isDoor(thing) && thing.place.mapId !== null && !thing.presence && !thing.roams && !thing.startsAlone

const asksFor =
  (world: ReachWorld, { base, states }: ReachThing) =>
  (flag: string): boolean => {
    const parts = [...base, ...states.flatMap(({ components }) => components)]
    return (
      states.some(({ when }) => when && conditionLeaves(when).some((leaf) => 'flag' in leaf && leaf.flag === flag)) ||
      parts.some(
        ({ type, actions }) =>
          type === 'actions' &&
          Array.isArray(actions) &&
          doesIn(
            world,
            actions,
            (action) =>
              action.type === 'if' &&
              conditionLeaves(action.condition).some((leaf) => 'flag' in leaf && leaf.flag === flag),
          ),
      )
    )
  }

/** From how many tiles away somebody can use it. */
const reachOf = ({ base, states }: ReachThing): number =>
  Math.max(1, nearTiles([...base, ...states.flatMap(({ components }) => components)]))

const nearest = (holds: readonly Hold[], door: ReachThing): ReachThing =>
  holds.map(({ plate }) => plate).toSorted((a, b) => tilesBetween(a, door) - tilesBetween(b, door))[0]
