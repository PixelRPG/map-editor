import {
  type ActionData,
  type AnsweredCondition,
  BUILT_IN_COMPONENT_SPECS,
  blockBodies,
  type ConditionLeaf,
  evaluateCondition,
  findArrivals,
  resolvePlacementDefinition,
} from '@pixelrpg/engine'

import { answerId } from '../answers-asked-for.ts'
import type { LinkRow } from '../link-row.ts'
import { itemsOf } from '../lists-in-game.ts'
import { componentsOf, withLists } from '../own-lists.ts'
import type { UsagePlace } from '../usage-owner.model.ts'
import { isDoor } from './door-lock.ts'
import { type ReachInput, type ReachThing, type ReachWorld, readWorld } from './reach-world.ts'
import { type Asked, type WaitKey, walk, type Walked } from './walk.ts'
import { askerAt } from './who-asks.ts'

/** Why nobody ever gets to the end of a game. */
export type EndOutOfReach =
  /** Something walls keep the hero from, although it is on a map they get to: the end itself, or the door towards it. */
  | {
      readonly why: 'wall'
      readonly place: UsagePlace
      /** Set for a door: the map the end is on. */
      readonly endMapId?: string
    }
  /** Nothing leads to the map of the end. `lastMapId` is the last one the hero gets to. */
  | { readonly why: 'no-way'; readonly endMapId: string; readonly lastMapId: string }
  /** `asker` waits for something the hero cannot have by then. */
  | {
      readonly why: 'waits'
      readonly leaf: Asked['leaf']
      readonly asker: UsagePlace
      readonly row: LinkRow | null
      /**
       * `nobody` in the game gives or does it; whoever does is `behind` what waits
       * for it; or is `apart`, where the hero never comes.
       */
      readonly giver: 'nobody' | 'behind' | 'apart'
      /** Who gives or does it, if somebody. */
      readonly givenAt?: UsagePlace
    }

type Waits = Extract<EndOutOfReach, { why: 'waits' }>

/** A gate or a door the hero gets to that never opens, whatever they do. */
export interface ShutGate {
  readonly gate: UsagePlace
  /** No gate and no door, but somebody whose step would take the hero to another place. */
  readonly isByStep?: true
  readonly waits: Waits
}

/** Nobody on any map ends the game. That is no fault: most games in the making have no end. */
export interface NoEndYet {
  readonly why: 'none-yet'
  readonly shut: ShutGate | null
}

/** The game can be finished, and beside the way there a gate stays shut. */
export interface ShutBesideTheWay {
  readonly why: 'side-gate'
  readonly shut: ShutGate
}

/** `null`: nothing to tell. */
export type EndAnswer = EndOutOfReach | NoEndYet | ShutBesideTheWay | null

const PEOPLE = ['item', 'comes-along', 'talked-to', 'answered'] as const
/** What may be handed to the hero to see whether it helps, the plainest first. */
const HELP = [['item'], PEOPLE, [...PEOPLE, 'flag']] as const

/**
 * Why the end of the game cannot be reached, or that there is none yet; `null`
 * when it can be and no gate stays shut, and whenever that is not certain.
 *
 * Once the walk is stuck it is told that the hero has what is asked for in
 * vain. If that leads to the end, one of those things is the reason; if not,
 * a wall is.
 */
export function* whyNoEnd(input: ReachInput): Generator<void, EndAnswer> {
  const world = yield* readWorld(input)
  return world ? yield* whyNoEndIn(world, input) : endUnread(input)
}

/**
 * {@link whyNoEnd} of a game that `readWorld` is not certain about. A step this
 * app does not know may lead anywhere, but it is no end: where no list has one, there is none.
 */
export function endUnread({ project, maps }: ReachInput): NoEndYet | null {
  const data = maps.flatMap(({ mapData }) => mapData ?? [])
  const isOpen = (id?: string) => data.some((map) => map.id === id)
  if (!isOpen(project.startup?.initialMapId) || !(project.maps ?? []).every(({ id }) => isOpen(id))) return null
  const library = project.entityLibrary ?? []
  const placed = data.flatMap(({ objectPlacements = [] }) =>
    objectPlacements.flatMap((one) => resolvePlacementDefinition(one, library) ?? []),
  )
  const people = [...placed, ...library.filter(({ id }) => id === project.playerActorId)]
  const lists = [
    ...withLists(people.flatMap(componentsOf)).lists,
    ...(project.items ?? []).flatMap(({ use }) => (use ? [use.actions] : [])),
  ]
  return lists.some((list) => doesIn({ project }, list, isEnd)) ? null : { why: 'none-yet', shut: null }
}

const isEnd = (action: ActionData): boolean => action.type === 'end-game'

/** {@link whyNoEnd} of a game that is read already. */
export function* whyNoEndIn(world: ReachWorld, input: ReachInput): Generator<void, EndAnswer> {
  const ends = endsOf(world)
  const plain = yield* walk(world)
  if (ends.length === 0) return { why: 'none-yet', shut: world.hasPartsOff ? null : yield* whatStaysShut(world, plain) }
  if (plain.ended) {
    const shut = world.hasPartsOff ? null : yield* whatStaysShut(world, yield* walk(world, { goesOn: true }))
    return shut && { why: 'side-gate', shut }
  }
  // A game system that is off and would make the difference has a row of its own.
  const asIfOn = world.hasPartsOff ? yield* readWorld(input, BUILT_IN_COMPONENT_SPECS) : null
  if (asIfOn && (yield* walk(asIfOn)).ended) return null

  const { waits, furthest } = yield* whatHelps(world, plain, ({ ended }) => ended)
  return furthest ? whereTheWallIs(world, furthest, ends) : waits
}

/** How many gates are looked at: each takes some walks. */
const MOST_GATES = 8

/**
 * The gate that is shut for the plainest reason: nobody does what it waits for, or only somebody behind it.
 * Without one, somebody who would take the hero along by a step and never does.
 */
function* whatStaysShut(world: ReachWorld, plain: Walked): Generator<void, ShutGate | null> {
  const isOpen = (thing: ReachThing, { met, open, locked }: Walked) =>
    isDoor(thing) ? met.has(thing) && !locked.has(thing) : open.has(thing)
  const gates = [...plain.met].filter((thing) => (thing.isGate || isDoor(thing)) && !isOpen(thing, plain))
  const shut = yield* plainest(world, plain, gates, isOpen)
  if (shut) return shut
  const goesOn = (thing: ReachThing, { tookAway }: Walked) => tookAway.has(thing)
  const carriers = [...plain.met].filter(
    (thing) => !thing.isGate && !isDoor(thing) && !goesOn(thing, plain) && does(world, thing, isWayOut),
  )
  const stays = yield* plainest(world, plain, carriers, goesOn)
  return stays && { ...stays, isByStep: true }
}

/** One without a map is not filled in yet, which is another row. */
const isWayOut = (action: ActionData): boolean => action.type === 'teleport' && action.targetMapId !== ''

function* plainest(
  world: ReachWorld,
  plain: Walked,
  gates: readonly ReachThing[],
  isOpen: (thing: ReachThing, walked: Walked) => boolean,
): Generator<void, ShutGate | null> {
  let found: ShutGate | null = null
  for (const gate of gates.slice(0, MOST_GATES)) {
    const { waits } = yield* whatHelps(world, plain, (walked) => isOpen(gate, walked), true)
    // An item nobody gives has a row of its own.
    if (!waits || (waits.giver === 'nobody' && 'itemId' in waits.leaf)) continue
    if (!found || GIVERS.indexOf(waits.giver) < GIVERS.indexOf(found.waits.giver)) {
      found = { gate: gate.place, waits }
    }
    if (waits.giver === GIVERS[0]) break
  }
  return found
}

const GIVERS: readonly Waits['giver'][] = ['nobody', 'behind', 'apart']

/**
 * What the hero lacks to get where `isThere` holds. With `furthest`, how far
 * they get with all that is asked for, it is nothing they could have.
 * `goesOn`: also behind the end of the game.
 */
export function* whatHelps(
  world: ReachWorld,
  plain: Walked,
  isThere: (walked: Walked) => boolean,
  goesOn = false,
): Generator<void, { waits: Waits | null; furthest?: Walked }> {
  let granted = new Set<WaitKey>()
  let walked = plain
  for (const kinds of HELP) {
    granted = new Set(keysToHelp(walked, kinds, granted))
    for (let before = -1; !isThere(walked) && before < granted.size; ) {
      before = granted.size
      walked = yield* walk(world, { granted, goesOn })
      if (!isThere(walked)) granted = new Set([...granted, ...keysToHelp(walked, kinds, granted)])
    }
    if (isThere(walked)) return { waits: yield* whatIsMissing(world, plain, granted, isThere, goesOn) }
  }
  return { waits: null, furthest: walked }
}

const keysToHelp = ({ asked }: Walked, kinds: readonly string[], had: ReadonlySet<WaitKey>): WaitKey[] => [
  ...had,
  ...[...asked.keys()].filter((key) => kinds.includes(key.slice(0, key.indexOf(':')))),
]

/** With all of `granted` the hero gets there: which of it is the reason, and where is it? */
function* whatIsMissing(
  world: ReachWorld,
  plain: Walked,
  granted: ReadonlySet<WaitKey>,
  isThere: (walked: Walked) => boolean,
  goesOn: boolean,
): Generator<void, Waits | null> {
  const needed = new Set(granted)
  // What somebody the hero gets to would do, if only they had the rest, is not the reason but its result.
  const results = [...granted].filter((key) => [...plain.met].some((thing) => givesKey(world, thing, key, plain)))
  const all = [...new Set([...results, ...[...granted].reverse()])]
  // By halves: of many gates each waits for what it remembers itself, and few of them are the reason.
  const groups = [all]
  for (let keys = groups.pop(); keys; keys = groups.pop()) {
    for (const key of keys) needed.delete(key)
    if (isThere(yield* walk(world, { granted: needed, goesOn }))) continue
    for (const key of keys) needed.add(key)
    const half = Math.ceil(keys.length / 2)
    if (keys.length > 1) groups.push(keys.slice(half), keys.slice(0, half))
  }
  const first = [...granted].find((key) => needed.has(key) && plain.asked.has(key))
  if (!first) return null
  const reached = yield* walk(world, { granted: needed, goesOn: true })
  return whyWaited(world, plain, reached, first)
}

/** Who has what `key` stands for; `all` is what the hero gets to with everything that is needed. */
function whyWaited(world: ReachWorld, plain: Walked, all: Walked, key: WaitKey, seen: readonly WaitKey[] = []): Waits {
  const asked = plain.asked.get(key) as Asked
  const { leaf, place: asker, row } = asked
  const givers = world.things.filter((thing) => gives(world, thing, asked))
  const waits = { why: 'waits', leaf, asker, row } as const
  if (givers.length === 0) return { ...waits, giver: isGivenByUse(world, leaf) ? 'apart' : 'nobody' }
  const met = givers.find((thing) => all.met.has(thing))
  if (met) return { ...waits, giver: 'behind', givenAt: met.place }
  // The one who has it may not be there yet, and wait for something else.
  const next = [...plain.asked].find(
    ([other, { place, row }]) =>
      other !== key &&
      !seen.includes(other) &&
      row?.kind === 'presence' &&
      givers.some((thing) => thing.place === place),
  )
  if (next) return whyWaited(world, plain, all, next[0], [...seen, key])
  return { ...waits, giver: 'apart', givenAt: givers[0].place }
}

/** Nothing the hero could have helps: the wall is before the end, or before the door that leads towards it. */
function whereTheWallIs(world: ReachWorld, { maps, met }: Walked, ends: readonly ReachThing[]): EndOutOfReach | null {
  const isOnReachedMap = ({ place }: ReachThing) => place.mapId !== null && maps.has(place.mapId)
  // An end on a tile they do get to never starts by itself; that is another row.
  if (ends.some((thing) => met.has(thing))) return null
  const end = ends.find(isOnReachedMap)
  if (end) return { why: 'wall', place: end.place }
  const endMapId = ends[0].place.mapId
  if (endMapId === null) return null

  const data = [...world.maps.values()].map((map) => map.data)
  const arrivals = findArrivals(world.project, data)
  const byPlacement = new Map(world.things.map((thing) => [`${thing.place.mapId}/${thing.place.placementId}`, thing]))
  const wanted = [endMapId]
  // Back from the end, door by door, to a map the hero is on.
  for (const mapId of wanted) {
    for (const { mapId: to, from } of arrivals) {
      const door = to === mapId && from ? byPlacement.get(`${from.mapId}/${from.placementId}`) : undefined
      if (!door || met.has(door)) continue
      if (isOnReachedMap(door)) return { why: 'wall', place: door.place, endMapId }
      if (door.place.mapId !== null && !wanted.includes(door.place.mapId)) wanted.push(door.place.mapId)
    }
  }
  const lastMapId = [...maps.keys()].at(-1)
  return lastMapId === undefined ? null : { why: 'no-way', endMapId, lastMapId }
}

/** Who ends the game: things on a map, and whoever gives the item that does. */
function endsOf(world: ReachWorld): ReachThing[] {
  const enders = (world.project.items ?? []).filter(({ use }) => use && doesIn(world, use.actions, isEnd))
  return world.things.filter(
    (thing) =>
      does(world, thing, isEnd) ||
      enders.some(({ id }) => gives(world, thing, { leaf: { type: 'has-item', itemId: id }, asker: null })),
  )
}

/** Whether `thing` gives or does what somebody waits for, when all goes well. */
export function gives(world: ReachWorld, thing: ReachThing, { leaf, asker }: Pick<Asked, 'leaf' | 'asker'>): boolean {
  // What a thing remembers for itself no other one can tell it.
  const isOwn = asker !== null && 'flag' in leaf && world.ownFlags.has(leaf.flag)
  if (isOwn && thing.place.placementId !== null && thing.place.placementId !== asker) return false
  if ('entityId' in leaf && leaf.type === 'talked-to') return thing.place.owner.id === leaf.entityId
  if ('itemId' in leaf && partsOf(thing).some((component) => itemsOf(component).includes(leaf.itemId))) return true
  return does(world, thing, (action) => {
    if (action.type === 'friend-join' && action.target === 'this') {
      return 'entityId' in leaf && thing.place.owner.id === leaf.entityId
    }
    if (action.type === 'ask' && 'askId' in leaf && leaf.askedBy.kind !== 'routine') {
      const askedBy = askerAt(world, thing, action)
      return (
        !!askedBy && action.options.some(({ id: optionId }) => isAnswer(leaf, { askedBy, askId: action.id, optionId }))
      )
    }
    return brings(world, action, leaf)
  })
}

const isAnswer = (leaf: AnsweredCondition, given: Omit<AnsweredCondition, 'type'>): boolean =>
  answerId(leaf) === answerId({ type: 'answered', ...given })

const givesKey = (world: ReachWorld, thing: ReachThing, key: WaitKey, { asked }: Walked): boolean => {
  const wanted = asked.get(key)
  return !!wanted && gives(world, thing, wanted)
}

/** Whether an item does it when it is used, or the hero does. */
export const isGivenByUse = (world: ReachWorld, leaf: ConditionLeaf): boolean =>
  (world.project.items ?? []).some(
    ({ use }) => use && doesIn(world, use.actions, (action) => brings(world, action, leaf)),
  )

function brings(world: ReachWorld, action: ActionData, leaf: ConditionLeaf): boolean {
  if ('itemId' in leaf) return action.type === 'give-item' && action.itemId === leaf.itemId
  if ('entityId' in leaf) {
    if (action.type !== 'friend-join' || action.target !== 'placement') return false
    const joins = world.things.find(({ place }) => place.placementId === action.targetPlacementId)
    return joins?.place.owner.id === leaf.entityId
  }
  // Whoever starts the scene lets the hero answer in it.
  if ('askId' in leaf) {
    return leaf.askedBy.kind === 'routine' && action.type === 'call-routine' && action.routineId === leaf.askedBy.id
  }
  if (!('flag' in leaf)) return false
  if (action.type === 'change-counter') return action.flag === leaf.flag
  if (action.type !== 'set-flag' || action.flag !== leaf.flag) return false
  return evaluateCondition(leaf, { flags: { [leaf.flag]: action.value }, bag: {}, gold: 0 })
}

const partsOf = ({ base, states }: ReachThing) => [...base, ...states.flatMap(({ components }) => components)]

const does = (world: ReachWorld, thing: ReachThing, isIt: (action: ActionData) => boolean): boolean =>
  partsOf(thing).some(
    ({ type, actions }) => type === 'actions' && Array.isArray(actions) && doesIn(world, actions as ActionData[], isIt),
  )

/** Whether a step of `list` is one, also within a step or in a scene it runs. */
export function doesIn(
  world: { readonly project: Pick<ReachWorld['project'], 'routines'> },
  list: readonly ActionData[],
  isIt: (action: ActionData) => boolean,
  called = new Set<string>(),
): boolean {
  return list.some((action) => {
    if (isIt(action)) return true
    if (action.type !== 'call-routine') return blockBodies(action).some((body) => doesIn(world, body, isIt, called))
    const { routineId } = action
    const routine = world.project.routines?.find(({ id }) => id === routineId)
    if (!routine || called.has(routineId)) return false
    called.add(routineId)
    return doesIn(world, routine.actions, isIt, called)
  })
}

/** Runs one of the walks above to its end at once. */
export function atOnce<T>(work: Generator<void, T>): T {
  for (;;) {
    const { done, value } = work.next()
    if (done) return value
  }
}
