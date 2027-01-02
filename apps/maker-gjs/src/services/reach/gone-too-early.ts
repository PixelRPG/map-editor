import type { ActionData, Condition, ConditionLeaf } from '@pixelrpg/engine'
import type { PathStep } from '@pixelrpg/gjs'

import { asksInVain } from '../items-nobody-gives.ts'
import { itemsOf, listsInGame } from '../lists-in-game.ts'
import type { LinkRow } from '../link-row.ts'
import type { UsagePlace } from '../usage-owner.model.ts'
import { gives, isGivenByUse } from './can-be-finished.ts'
import type { ReachThing, ReachWorld } from './reach-world.ts'
import { walk } from './walk.ts'

/** Somebody who can be gone for good while they still have what somebody else asks for. */
export interface GoneTooEarly {
  readonly giver: UsagePlace
  readonly itemId: string
  /** Who sends them away: often the giver, whose own talk ends with it. */
  readonly sender: UsagePlace
  /** Whose list the step stands in: the sender's, or a routine's. */
  readonly place: UsagePlace
  readonly row: LinkRow
}

/**
 * Who goes away with something that is needed. Only what is certain: the hero
 * can go there as the game begins, with empty hands, and only their own
 * answers decide what happens then. Who is there only at times, or is sent
 * away later on, is not told: that takes the order in which things happen.
 */
export function* goneTooEarly(world: ReachWorld): Generator<void, GoneTooEarly[]> {
  if (world.hasPartsOff) return []
  const gifts = yield* onlyGifts(world)
  if (gifts.length === 0) return []
  const first = yield* walk(world, { asItBegins: true })
  const later = yield* walk(world, { goesOn: true })
  const gone: GoneTooEarly[] = []
  for (const { giver, itemId } of gifts) {
    if (!later.met.has(giver)) continue
    for (const sender of first.met) {
      yield
      const step = new Leaving(world, giver, itemId).stepOf(sender)
      if (!step) continue
      gone.push({ giver: giver.place, itemId, sender: sender.place, ...step })
      break
    }
  }
  return gone
}

interface Gift {
  readonly giver: ReachThing
  readonly itemId: string
}

/** Items one step of one thing gives, and nothing else in the game, that somebody else needs. */
function* onlyGifts(world: ReachWorld): Generator<void, Gift[]> {
  const { project, things } = world
  const maps = [...world.maps.values()].map(({ data }) => data)
  const inGame = listsInGame({ project, maps, characterIds: [] })
  const gifts: Gift[] = []
  for (const { id: itemId } of project.items ?? []) {
    yield
    const leaf: ConditionLeaf = { type: 'has-item', itemId }
    if (isGivenByUse(world, leaf)) continue
    const givers = things.filter((thing) => gives(world, thing, { leaf, asker: null }))
    const [giver] = givers
    if (givers.length !== 1 || giver.place.mapId === null) continue
    // Who sells or drops it has other ways than a talk.
    const parts = [...giver.base, ...giver.states.flatMap(({ components }) => components)]
    if (parts.some((part) => itemsOf(part).includes(itemId))) continue
    const askers = asksInVain(inGame, (one) => one === itemId).get(itemId) ?? []
    const { mapId, placementId } = giver.place
    const isOther = ({ place }: { place: UsagePlace }) => place.mapId !== mapId || place.placementId !== placementId
    if (askers.some(isOther)) gifts.push({ giver, itemId })
  }
  return gifts
}

type Step = Pick<GoneTooEarly, 'place' | 'row'>
/** What can have happened by some point of a list, whatever the hero chose. */
interface Ways {
  /** They are still there, and the list goes on. */
  readonly here: boolean
  /** They are gone, and the list goes on: it may still give the gift. */
  readonly gone: Step | null
  /** The list is over with them gone. */
  readonly lost: Step | null
}
/** So many steps of one thing are read. Routines that call each other several times would otherwise take for ever. */
const MOST_STEPS = 2000
const OVER: Ways = { here: false, gone: null, lost: null }

/** Follows a list along every way the hero can choose, to one that ends without the gift and without who has it. */
class Leaving {
  private _stepsLeft = MOST_STEPS

  constructor(
    private readonly _world: ReachWorld,
    private readonly _giver: ReachThing,
    private readonly _itemId: string,
  ) {}

  stepOf(sender: ReachThing): Step | null {
    this._stepsLeft = MOST_STEPS
    const { base, states, presence, place } = sender
    // Who may be another one by then may do something else, too.
    const mayChange = states.some(
      ({ when, components }) =>
        !this._isFalseAtFirst(when) && components.some(({ type }) => type === 'actions' || type === 'trigger'),
    )
    if (presence || mayChange) return null
    let ways: Ways = { ...OVER, here: true }
    for (const { type, actions } of base) {
      if (type === 'actions' && Array.isArray(actions)) ways = this._follow(actions, ways, sender, place, [], [])
    }
    // What was not read to its end may still give it.
    return this._stepsLeft < 0 ? null : (ways.lost ?? ways.gone)
  }

  private _follow(
    list: readonly ActionData[],
    from: Ways,
    sender: ReachThing,
    place: UsagePlace,
    path: readonly PathStep[],
    called: readonly string[],
  ): Ways {
    let ways = from
    for (const action of list) {
      if (this._stepsLeft < 0 || (!ways.here && !ways.gone)) break
      this._stepsLeft--
      const into = (body: string, inner: readonly ActionData[]) =>
        this._follow(inner, ways, sender, place, [...path, { action: action.id, body }], called)
      switch (action.type) {
        case 'give-item':
          if (action.itemId === this._itemId) return { ...OVER, lost: ways.lost }
          break
        case 'go-away':
          if (this._isGiver(action, sender)) {
            const step: Step = { place, row: { kind: 'step', place: { path, action: action.id } } }
            ways = { here: false, gone: ways.gone ?? step, lost: ways.lost }
          }
          break
        case 'friend-join':
          // Whoever comes along is with the hero.
          if (this._isGiver(action, sender)) return { ...OVER, lost: ways.lost }
          break
        case 'ask':
          ways = union(action.options.map((option) => into(option.id, option.actions)))
          break
        case 'if': {
          const otherwise = action.otherwise ? into('otherwise', action.otherwise) : ways
          // What cannot be said for sure has to come out the same both ways.
          ways = this._isFalseAtFirst(action.condition) ? otherwise : common(into('then', action.then), otherwise)
          break
        }
        case 'repeat':
          if (action.times > 0) ways = into('actions', action.actions)
          break
        case 'call-routine': {
          const { routineId } = action
          const routine = this._world.project.routines?.find(({ id }) => id === routineId)
          if (!routine || called.includes(routineId)) break
          const at: UsagePlace = { mapId: null, placementId: null, owner: { kind: 'routine', id: routineId } }
          ways = this._follow(routine.actions, ways, sender, at, [], [...called, routineId])
          break
        }
        case 'stop':
          return { ...OVER, lost: ways.lost ?? ways.gone }
        case 'end-game':
          return { ...OVER, lost: ways.lost }
      }
    }
    return ways
  }

  private _isGiver({ target, targetPlacementId }: { target: string; targetPlacementId?: string }, sender: ReachThing) {
    if (target === 'this') return sender === this._giver
    // A step finds nobody on another map.
    const { mapId, placementId } = this._giver.place
    return targetPlacementId === placementId && sender.place.mapId === mapId
  }

  /** Whether it surely does not hold for a hero with nothing in the bag. */
  private _isFalseAtFirst(condition: Condition | undefined): boolean {
    if (!condition) return false
    if ('type' in condition && (condition.type === 'all' || condition.type === 'any')) {
      const { of } = condition
      if (condition.type === 'all') return of.some((leaf) => this._isFalseAtFirst(leaf))
      return of.length > 0 && of.every((leaf) => this._isFalseAtFirst(leaf))
    }
    if (!('itemId' in condition)) return false
    // A scene that begins by itself may have put it there.
    return !this._world.things.some(
      (thing) => thing.startsAlone && gives(this._world, thing, { leaf: condition, asker: null }),
    )
  }
}

const union = (all: readonly Ways[]): Ways => ({
  here: all.some(({ here }) => here),
  gone: all.find(({ gone }) => gone)?.gone ?? null,
  lost: all.find(({ lost }) => lost)?.lost ?? null,
})

/** Of two ways nobody can choose between only what comes of both. */
const common = (one: Ways, other: Ways): Ways => ({
  here: one.here && other.here,
  gone: other.gone && one.gone,
  lost: other.lost && one.lost,
})
