import {
  type ActionData,
  blockBodies,
  type ComponentData,
  type ConditionLeaf,
  conditionLeaves,
  evaluateCondition,
  type FlagValue,
} from '@pixelrpg/engine'

import { conditionCan } from '../condition-can.ts'
import { isDoor } from './door-lock.ts'
import { cellOf, type ReachThing, type ReachWorld } from './reach-world.ts'
import { type Walked, walk } from './walk.ts'

/** A gate or a door that is open only while somebody stands on a plate, and shuts as they step off it. */
export interface HeldGate {
  readonly gate: ReachThing
  /** The plate that holds it, the nearest where one of several does. */
  readonly plate: ReachThing
  /** How many it takes: one for each plate that has to be down at once, and one who goes through. */
  readonly needs: number
}

/** What a list may do on a plate without anybody leaving it, or something else becoming possible. */
const QUIET: ReadonlySet<string> = new Set([
  'set-flag',
  'play-sfx',
  'show-sign',
  'leave-trace',
  'show-text',
  'change-music',
  'change-mood',
  'wait',
  'camera-look-at',
])
/** Of those, the steps that take no time: a flag set back after a wait leaves time to run to the gate. */
const AT_ONCE: ReadonlySet<string> = new Set([
  'set-flag',
  'play-sfx',
  'show-sign',
  'leave-trace',
  'change-music',
  'change-mood',
])

type SetFlag = Extract<ActionData, { type: 'set-flag' }>
const isSetFlag = (action: ActionData): action is SetFlag => action.type === 'set-flag'

/** Values of a flag that last for as long as somebody stands on `plate`. */
export interface Hold {
  readonly plate: ReachThing
  readonly flag: string
  readonly value: FlagValue
}

/**
 * The gates one hero alone never gets through: the plate that opens them comes up
 * as soon as nobody stands on it. Only heroes hold a plate down, no friend, enemy
 * or thing does (`TriggerSystem`).
 *
 * Whatever else could open such a gate, or keep it open, takes it off this list:
 * another step that sets the flag, a counter, a plate that comes up later or only
 * once, a condition this cannot read, and a plate right beside it, for whoever
 * steps from it into the gate stands in it as it shuts. So does everybody else
 * who walks, be it a friend or an enemy: where one could come by, nothing is certain.
 * Doors are asked in another way (`heldDoors`).
 */
export function heldGates(world: ReachWorld): HeldGate[] {
  const holds = holdsOf(world)
  if (holds.length === 0) return []
  const loose = looseValues(world, holds)
  const hasWalkers = whereSomebodyWalks(world)
  return world.things.flatMap((gate) => {
    if (!gate.isGate || isDoor(gate) || gate.presence || gate.roams || gate.place.mapId === null) return []
    const held = needed(gate, holds, loose)
    if (held.length === 0 || held.some(({ plate }) => tilesBetween(plate, gate) <= 1)) return []
    // Nobody stands on a map the heroes are not on.
    if (held.every(({ plate }) => plate.place.mapId === gate.place.mapId) && hasWalkers(gate.place.mapId)) return []
    // Two flags of one plate need one foot.
    const feet = new Set(held.map(({ plate }) => tileOf(plate)))
    return [{ gate, plate: held[0].plate, needs: feet.size + 1 }]
  })
}

/**
 * Those of `gates` that keep somebody from something: with all of them shut
 * there is a tile or a map the hero does not get to any more. One with another
 * way round it, or with nothing behind it, is no riddle.
 */
export function* gatesThatMatter(world: ReachWorld, gates: readonly HeldGate[]): Generator<void, HeldGate[]> {
  if (gates.length === 0) return []
  const open = yield* walk(world, { goesOn: true })
  const found: HeldGate[] = []
  for (const one of gates.filter(({ gate }) => open.met.has(gate)).slice(0, MOST_GATES)) {
    const shut = yield* walk(world, { goesOn: true, shut: new Set([one.gate]) })
    if (leadsFurther(world, open, shut, one.gate)) found.push(one)
  }
  return found
}

/** How many gates are looked at: each takes a walk. */
export const MOST_GATES = 8

function leadsFurther(world: ReachWorld, open: Walked, shut: Walked, gate: ReachThing): boolean {
  for (const [mapId, cells] of open.maps) {
    const without = shut.maps.get(mapId)
    if (!without) return true
    const data = world.maps.get(mapId)?.data
    const own = data && gate.place.mapId === mapId ? cellOf(data, gate.tileX, gate.tileY) : -1
    if (cells.some((reached, cell) => reached === 1 && without[cell] !== 1 && cell !== own)) return true
  }
  return false
}

export const tileOf = ({ place, tileX, tileY }: ReachThing): string => `${place.mapId} ${tileX} ${tileY}`

/** How many steps it is from one to the other, also slanting ones; endless to another map. */
export function tilesBetween(plate: ReachThing, gate: ReachThing): number {
  if (plate.place.mapId !== gate.place.mapId) return Number.POSITIVE_INFINITY
  return Math.max(Math.abs(plate.tileX - gate.tileX), Math.abs(plate.tileY - gate.tileY))
}

/** The plates that are a step onto a tile and, on the same tile, a step off it that takes the same back at once. */
export function holdsOf({ things, ownFlags }: ReachWorld): Hold[] {
  const byTile = Map.groupBy(
    things.filter(({ place }) => place.mapId !== null),
    tileOf,
  )
  return [...byTile.values()].flatMap((there) => {
    const up = there.flatMap((thing) => (steppedOn(thing, 'walk-off', false) ? atOnce(listOf(thing)) : []))
    return there.flatMap((plate): Hold[] => {
      const list = listOf(plate)
      if (!steppedOn(plate, 'walk-onto', true) || !list.every(({ type }) => QUIET.has(type))) return []
      return list.filter(isSetFlag).flatMap(({ flag, value }) => {
        // The last word is what counts, as in the game.
        const back = up.findLast((step) => step.flag === flag)
        return back && back.value !== value && !ownFlags.has(flag) ? [{ plate, flag, value }] : []
      })
    })
  })
}

/** Whether nothing but a step `on` it sets it off, whatever has happened, and again each time unless `mayBeOnce`. */
function steppedOn({ base, states, presence }: ReachThing, on: string, mayBeOnce: boolean): boolean {
  const triggers = base.filter(({ type }) => type === 'trigger')
  const blocks = base.some(({ type, blocking }) => type === 'collision' && blocking !== false)
  return (
    triggers.length === 1 &&
    triggers[0].on === on &&
    (mayBeOnce || !triggers[0].once) &&
    states.length === 0 &&
    !presence &&
    !blocks
  )
}

const listOf = ({ base }: ReachThing): ActionData[] => base.flatMap(actionsOf)

const actionsOf = ({ type, actions }: ComponentData): ActionData[] =>
  type === 'actions' && Array.isArray(actions) ? (actions as ActionData[]) : []

/** What a list sets before anything in it takes time. */
function atOnce(list: readonly ActionData[]): SetFlag[] {
  const end = list.findIndex(({ type }) => !AT_ONCE.has(type))
  return (end < 0 ? list : list.slice(0, end)).filter(isSetFlag)
}

/** Whatever a hit can push, a straw doll too. */
const canBePushed = ({ base }: ReachThing): boolean => base.some(({ type }) => type === 'hurtbox')

/** On which maps somebody else than a hero could get into a gate: a friend may be brought to any. */
function whereSomebodyWalks({ project, things }: ReachWorld): (mapId: string) => boolean {
  const steps = (list: readonly ActionData[]): ActionData[] =>
    list.flatMap((action) => [action, ...blockBodies(action).flatMap(steps)])
  const walks = (action: ActionData) => action.type === 'move-route' && action.target !== 'player'
  const everywhere = steps([
    ...(project.items ?? []).flatMap(({ use }) => use?.actions ?? []),
    ...(project.routines ?? []).flatMap(({ actions }) => actions),
  ])
  const byThing = things.map((thing) => {
    const parts = [...thing.base, ...thing.states.flatMap(({ components }) => components)]
    return { thing, list: steps(parts.flatMap(actionsOf)) }
  })
  const all = [...everywhere, ...byThing.flatMap(({ list }) => list)]
  if (all.some(({ type }) => type === 'friend-join') || everywhere.some(walks)) return () => true
  const maps = new Set(
    byThing.flatMap(({ thing, list }) =>
      thing.roams || canBePushed(thing) || list.some(walks) ? [thing.place.mapId] : [],
    ),
  )
  return (mapId) => maps.has(mapId)
}

/** Every value a flag can have while nobody stands on a plate; `null` = any. */
function looseValues(world: ReachWorld, holds: readonly Hold[]): Map<string, FlagValue[] | null> {
  const { project, things, flags } = world
  const values = new Map<string, FlagValue[] | null>(flags.map(({ id, initial }) => [id, [initial]]))
  const plates = new Set(holds.map(({ plate }) => plate))
  const isHeld = (thing: ReachThing, { flag, value }: SetFlag) =>
    plates.has(thing) && holds.some((hold) => hold.plate === thing && hold.flag === flag && hold.value === value)
  const note = (action: ActionData, thing?: ReachThing) => {
    if (action.type === 'change-counter') values.set(action.flag, null)
    else if (isSetFlag(action) && !(thing && isHeld(thing, action))) values.get(action.flag)?.push(action.value)
    for (const body of blockBodies(action)) for (const inner of body) note(inner)
  }
  for (const thing of things) {
    const parts = [...thing.base, ...thing.states.flatMap(({ components }) => components)]
    for (const action of parts.flatMap(actionsOf)) note(action, thing)
  }
  for (const { use } of project.items ?? []) for (const action of use?.actions ?? []) note(action)
  for (const { actions } of project.routines ?? []) for (const action of actions) note(action)
  return values
}

/** A plate for each flag without which none of the states of `gate` opens it; none when it can be open without. */
function needed(
  gate: ReachThing,
  holds: readonly Hold[],
  loose: ReadonlyMap<string, readonly FlagValue[] | null>,
): Hold[] {
  const ways = gate.states.filter(({ components }) =>
    components.some(({ type, blocking }) => type === 'collision' && blocking === false),
  )
  const canBe = (leaf: ConditionLeaf, value: FlagValue) =>
    'flag' in leaf && evaluateCondition(leaf, { flags: { [leaf.flag]: value }, bag: {}, gold: 0 })
  // Whether it can be open while the plates of `flag` are up, whatever else is so.
  const canWithout = (flag: string) =>
    ways.some(
      ({ when }) =>
        !when ||
        conditionCan(when, (leaf) => {
          if (!('flag' in leaf) || leaf.flag !== flag) return true
          const values = loose.get(flag)
          return !values || values.some((value) => canBe(leaf, value))
        }),
    )
  const asked = ways.flatMap(({ when }) => (when ? conditionLeaves(when) : []))
  return [...Map.groupBy(holds, ({ flag }) => flag)].flatMap(([flag, own]) => {
    if (canWithout(flag)) return []
    const opening = own.filter(({ value }) =>
      asked.some((leaf) => 'flag' in leaf && leaf.flag === flag && canBe(leaf, value)),
    )
    return opening.toSorted((a, b) => tilesBetween(a.plate, gate) - tilesBetween(b.plate, gate)).slice(0, 1)
  })
}
