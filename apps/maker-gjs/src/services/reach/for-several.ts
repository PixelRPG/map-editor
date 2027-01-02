import { canBeSoFarApart, playersOf } from '@pixelrpg/engine'

import type { UsagePlace } from '../usage-owner.model.ts'
import { heldDoors } from './held-doors.ts'
import { gatesThatMatter, type HeldGate, heldGates, MOST_GATES } from './held-gates.ts'
import type { ReachThing, ReachWorld } from './reach-world.ts'
import { walk } from './walk.ts'

/** A gate somebody has to hold open, by the plate for it. */
export interface GateAndPlate {
  readonly gate: UsagePlace
  readonly plate: UsagePlace
  /** How many it takes. */
  readonly needs: number
}

/** What a game asks of those who play together, and they cannot do. */
export interface ForSeveral {
  /** How many can play, where there is something to tell. */
  readonly players: number
  /** Gates that take more than can play. */
  readonly shortOf: readonly GateAndPlate[]
  /** Gates on another map than their plate: at one screen a door takes everybody along, so nobody is left to stand on it. */
  readonly elsewhere: readonly GateAndPlate[]
  /** Gates so far from their plate that two at one screen never get that far apart. */
  readonly tooFar: readonly GateAndPlate[]
  /** Several get to the end of the game, and one alone does not: what stops them, and how many it takes. */
  readonly alone: { readonly place: UsagePlace; readonly needs: number } | null
}

export const NOTHING_FOR_SEVERAL: ForSeveral = { players: 1, shortOf: [], elsewhere: [], tooFar: [], alone: null }

export function* forSeveral(world: ReachWorld): Generator<void, ForSeveral> {
  const players = playersOf(world.project)
  const held = [...heldGates(world), ...(yield* heldDoors(world))]
  const matter = yield* gatesThatMatter(world, held)
  const here = matter.filter((one) => !isElsewhere(one))
  const enough = here.filter(({ needs }) => needs <= players)
  const gates = {
    shortOf: here.filter(({ needs }) => needs > players).map(places),
    elsewhere: matter.filter(isElsewhere).map(places),
    tooFar: enough.filter((one) => isTooFar(world, one)).map(places),
  }
  const alone = players > 1 ? yield* whatStopsOne(world, held, players) : null
  // The same for every game that is well, or the number alone would be news to whoever shows it.
  const isWell = !alone && Object.values(gates).every((found) => found.length === 0)
  return isWell ? NOTHING_FOR_SEVERAL : { players, ...gates, alone }
}

const isElsewhere = ({ gate, plate }: HeldGate): boolean => gate.place.mapId !== plate.place.mapId
const places = ({ gate, plate, needs }: HeldGate): GateAndPlate => ({ gate: gate.place, plate: plate.place, needs })

function isTooFar({ maps, project }: ReachWorld, { gate, plate }: HeldGate): boolean {
  const map = maps.get(gate.place.mapId ?? '')?.data
  if (!map) return false
  // Whoever goes through needs only to be over the edge of the gate, and the other to stand on that of the plate.
  const between = (a: number, b: number) => Math.max(0, Math.abs(a - b) - 1)
  const apart = { width: between(gate.tileX, plate.tileX), height: between(gate.tileY, plate.tileY) }
  return !canBeSoFarApart(map, project.ui?.screen, apart)
}

/** `null` when one alone gets to the end, or nobody does, which is for another row to say. */
function* whatStopsOne(
  world: ReachWorld,
  held: readonly HeldGate[],
  players: number,
): Generator<void, ForSeveral['alone']> {
  const shut = new Set(held.map(({ gate }) => gate))
  const one = yield* walk(world, { players: 1, shut })
  if (one.ended) return null
  const never = held.filter((gate) => gate.needs > players || isElsewhere(gate)).map(({ gate }) => gate)
  if (!(yield* walk(world, { players, shut: new Set(never) })).ended) return null
  const gates = held.filter(({ gate }) => one.met.has(gate))
  for (const { gate, needs } of gates.slice(0, MOST_GATES)) {
    if ((yield* walk(world, { players: 1, shut: without(shut, gate) })).ended) return { place: gate.place, needs }
  }
  for (const [key, { place, atLeast }] of [...one.askedOfMore].slice(0, MOST_GATES)) {
    if ((yield* walk(world, { players: 1, shut, granted: new Set([key]) })).ended) return { place, needs: atLeast }
  }
  // It takes more than one of them, so the first is where to begin.
  const [gate] = gates
  const [asker] = one.askedOfMore.values()
  if (gate) return { place: gate.gate.place, needs: gate.needs }
  return asker ? { place: asker.place, needs: asker.atLeast } : null
}

const without = (all: ReadonlySet<ReachThing>, one: ReachThing) => new Set([...all].filter((thing) => thing !== one))
