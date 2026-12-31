import { type ComponentData, conditionLeaves, isPerson, resolvePlacementDefinition } from '@pixelrpg/engine'

import type { UsagePlace } from '../usage-owner.model.ts'
import { leadsSomewhere } from '../walled-in.ts'
import { cellOf, type ReachThing, type ReachWorld } from './reach-world.ts'
import { isSteppedOn, walk } from './walk.ts'

/** What somebody has for the hero. */
const HAS_SOMETHING: ReadonlySet<string> = new Set(['shop', 'inn', 'item', 'dialogue'])

/** How the hero sets a thing off by being there. */
const BY_BEING_THERE: ReadonlySet<unknown> = new Set(['action-button', 'walk-onto', 'walk-off', 'near'])

/** Who and what nobody gets to, by what is wrong with the place. */
export interface OutOfReach {
  /** Walls or water on every tile around. */
  readonly shutIn: readonly UsagePlace[]
  /** The hero has to step on it, and it lies on a wall or in water itself. */
  readonly onWall: readonly UsagePlace[]
}

export const NOTHING_OUT_OF_REACH: OutOfReach = { shutIn: [], onWall: [] }

/**
 * Who and what the hero has to get to and cannot, for there is water or a wall
 * on every tile around, as when somebody painted a lake where they stand.
 * People talk, give or sell something, or a task asks whether one talked to
 * them. A sign has something to read, a chest something in it.
 *
 * Something to pick up, or a plate, needs its own tile, too: beside a wall it lies
 * on, the hero stands right next to it and never gets it.
 *
 * Only the tiles right around them are looked at: who is behind a gate that
 * never opens, or on an island, is no fault of the place they stand on. Not
 * told either: who goes about or is there only at times, whom a step takes from
 * there, and who has something beside them that one can use, like a counter.
 * Gates and doors are `walledIn`, what is beyond the edge is `beyondTheEdge`.
 */
export function* outOfReach(world: ReachWorld): Generator<void, OutOfReach> {
  const asked = new Set(
    (world.project.tasks ?? []).flatMap(({ doneWhen }) =>
      conditionLeaves(doneWhen).flatMap((leaf) => ('entityId' in leaf ? [leaf.entityId] : [])),
    ),
  )
  const wanted = world.things.filter(
    (thing) =>
      (asked.has(thing.place.owner.id) || hasSomething(thing)) && (isSomebody(world, thing) || isUsedThere(thing)),
  )
  yield
  const staying = wanted.filter((thing) => !thing.roams && !thing.startsAlone && !thing.presence)
  const shut = staying.filter((thing) => isShutIn(world, thing))
  const covered = staying.filter((thing) => !shut.includes(thing) && isOnWall(world, thing))
  if (shut.length + covered.length === 0) return NOTHING_OUT_OF_REACH
  const { met, maps } = yield* walk(world, { goesOn: true })
  // A map nobody gets to has a row of its own.
  const missed = (things: readonly ReachThing[]) =>
    things.filter((thing) => !met.has(thing) && maps.has(thing.place.mapId ?? '')).map(({ place }) => place)
  return { shutIn: missed(shut), onWall: missed(covered) }
}

function hasSomething({ base, states }: ReachThing): boolean {
  const components = [base, ...states.map((state) => state.components)].flat()
  return components.some(
    ({ type, actions }) =>
      HAS_SOMETHING.has(type) || (type === 'actions' && Array.isArray(actions) && !!actions.length),
  )
}

function isSomebody({ maps, project }: ReachWorld, { place }: ReachThing): boolean {
  const placements = maps.get(place.mapId ?? '')?.data.objectPlacements ?? []
  const placement = placements.find(({ id }) => id === place.placementId)
  const thing = placement && resolvePlacementDefinition(placement, project.entityLibrary ?? [])
  return !!thing && isPerson(thing)
}

/** A sign, a chest or something to pick up: nothing happens with it unless the hero comes. */
function isUsedThere({ base, states, isGate }: ReachThing): boolean {
  const parts = [base, ...states.map((state) => state.components)]
  return (
    !isGate && !parts.some(leadsSomewhere) && base.some(({ type, on }) => type === 'trigger' && BY_BEING_THERE.has(on))
  )
}

/** Whether the hero would have to stand where there is a wall. A gate on the same tile takes that away, and has rows of its own. */
function isOnWall({ maps, things }: ReachWorld, { base, place, tileX, tileY }: ReachThing): boolean {
  const map = maps.get(place.mapId ?? '')
  const cell = map ? cellOf(map.data, tileX, tileY) : -1
  if (!map || cell < 0 || !map.walls[cell]) return false
  const modes = base.flatMap(({ type, on }) => (type === 'trigger' ? [on] : []))
  return (
    isSteppedOn(base, modes) &&
    !things.some(
      (other) => other.isGate && other.place.mapId === place.mapId && other.tileX === tileX && other.tileY === tileY,
    )
  )
}

/** Whether every tile around it is a wall and nothing stands there that opens or answers. */
function isShutIn({ maps, things }: ReachWorld, { place, tileX, tileY }: ReachThing): boolean {
  const map = maps.get(place.mapId ?? '')
  if (!map || cellOf(map.data, tileX, tileY) < 0) return false
  for (let y = tileY - 1; y <= tileY + 1; y++) {
    for (let x = tileX - 1; x <= tileX + 1; x++) {
      if (x === tileX && y === tileY) continue
      const cell = cellOf(map.data, x, y)
      if (cell >= 0 && !map.walls[cell]) return false
    }
  }
  return !things.some(
    (other) =>
      other.place.mapId === place.mapId &&
      other.place.placementId !== place.placementId &&
      Math.max(Math.abs(other.tileX - tileX), Math.abs(other.tileY - tileY)) === 1 &&
      (other.isGate || other.base.some(isUsed)),
  )
}

const isUsed = ({ type, on }: ComponentData): boolean => type === 'trigger' && on === 'action-button'
