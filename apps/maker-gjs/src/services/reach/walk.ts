import {
  type ActionData,
  canAnswerOverCounter,
  type CounterGround,
  type BlockAction,
  type ComponentData,
  type Condition,
  type ConditionLeaf,
  conditionLeaves,
  conditionStateFor,
  EMPTY_HELD,
  evaluateCondition,
  type FlagValue,
  findArrivals,
  type MapData,
  NEAR_TILES,
  placesOverCounter,
  type TileCoord,
  type HasGoldCondition,
  type PlayersCondition,
  waysInto,
} from '@pixelrpg/engine'
import type { PathStep } from '@pixelrpg/gjs'

import { answerId } from '../answers-asked-for.ts'
import { conditionCan } from '../condition-can.ts'
import { leafCan, type Possible } from '../leaf-can.ts'
import type { LinkRow } from '../link-row.ts'
import { itemsOf } from '../lists-in-game.ts'
import type { UsagePlace } from '../usage-owner.model.ts'
import { isDoor, waysThrough } from './door-lock.ts'
import { cellOf, type ReachMap, type ReachThing, type ReachWorld } from './reach-world.ts'
import { askerAt } from './who-asks.ts'

/**
 * What a condition waits for: `item:key`, `flag:day`, … The same for all who ask,
 * but for what each thing remembers by itself: `flag:open@gate`.
 */
export type WaitKey = string

/** A question the hero got to, that nothing they got to can answer. */
export interface Asked {
  /** Who else plays is up to no thing of the game, and coins may come from anywhere. */
  readonly leaf: Exclude<ConditionLeaf, PlayersCondition | HasGoldCondition>
  readonly place: UsagePlace
  /** The placement that asks; its list can be in a routine. `null` for the hero, an item or a task. */
  readonly asker: string | null
  readonly row: LinkRow | null
}

/** How far the hero gets. */
export interface Walked {
  /** Whether they get to an "End the game". */
  readonly ended: boolean
  /** The cells reached of each map, by `boundsIndex`, in the order in which the maps were entered. */
  readonly maps: ReadonlyMap<string, Uint8Array>
  /** Whom they get to. */
  readonly met: ReadonlySet<ReachThing>
  /** The gates that are open by then. */
  readonly open: ReadonlySet<ReachThing>
  /** The doors they get to and not through. */
  readonly locked: ReadonlySet<ReachThing>
  /** Those with a step that takes the hero to another place. */
  readonly tookAway: ReadonlySet<ReachThing>
  /** What is asked in vain, each key once, where it is asked first. */
  readonly asked: ReadonlyMap<WaitKey, Asked>
  /** What waits for more to play than {@link WalkOptions.players}. */
  readonly askedOfMore: ReadonlyMap<WaitKey, AskedOfMore>
}

/** Something the hero got to that waits until `atLeast` play. */
export interface AskedOfMore {
  readonly atLeast: number
  readonly place: UsagePlace
}

export interface WalkOptions {
  /** What counts as had, wherever it comes from. */
  readonly granted?: ReadonlySet<WaitKey>
  /** Goes on behind the end of the game, to see everything. */
  readonly goesOn?: boolean
  /**
   * The other way round: only what the hero surely gets to as the game begins,
   * before anything has happened. Nothing is learnt or given, nobody moves, and
   * they step on nothing but doors.
   */
  readonly asItBegins?: boolean
  /** Gates that no state opens, only a step that takes them away, and doors that let nobody through. */
  readonly shut?: ReadonlySet<ReachThing>
  /** `door` alone does not see what these plates do to `flag`, as if nobody stood on them. */
  readonly up?: { readonly door: ReachThing; readonly flag: string; readonly plates: ReadonlySet<ReachThing> }
  /** How many play; absent = as many as anything waits for. */
  readonly players?: number
}

function waitKeyOf(world: ReachWorld, leaf: ConditionLeaf, asker: string | null): WaitKey {
  if ('itemId' in leaf) return `item:${leaf.itemId}`
  if ('taskId' in leaf) return `task:${leaf.taskId}`
  if ('atLeast' in leaf) return `players:${leaf.atLeast}`
  if ('amount' in leaf) return `gold:${leaf.amount}`
  if ('askId' in leaf) return `answered:${answerId(leaf)}`
  if ('entityId' in leaf) return `${leaf.type}:${leaf.entityId}`
  return asker !== null && world.ownFlags.has(leaf.flag) ? `flag:${leaf.flag}@${asker}` : `flag:${leaf.flag}`
}

/** Who has the list that runs. */
interface Teller {
  /** `null` = an item or the hero, whose list can run anywhere. */
  readonly thing: ReachThing | null
  readonly place: UsagePlace
}

/** What one thing remembers for itself of one flag, on top of what all share. */
interface OwnFlag {
  readonly values: Set<FlagValue>
  isCounted: boolean
}
type OwnFlags = Map<string, OwnFlag>

const SIDES = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
] as const

/** Set off by the hero's feet, on its own tile. */
const BY_STEPPING: ReadonlySet<unknown> = new Set(['walk-onto', 'walk-off'])

/**
 * Walks through the whole game from its start without playing it. Everything
 * that could open, move, be learnt or be brought counts as open as soon as the
 * hero gets to whoever does it, whatever else it costs, and nothing is ever
 * used up or shut again. So what is out of reach here is so in the game, too;
 * what is in reach here need not be.
 *
 * `yield` hands over, so that somebody can go on typing meanwhile.
 */
export function* walk(world: ReachWorld, options: WalkOptions = {}): Generator<void, Walked> {
  const walker = new Walker(world, options)
  while (walker.isGoingOn) {
    for (const map of world.maps.values()) if (walker.flood(map)) yield
    let count = 0
    walker.beginRound()
    for (const things of walker.thingsByMap()) {
      for (const thing of things) {
        walker.visit(thing)
        if (++count % 200 === 0) yield
      }
    }
    walker.endRound()
    yield
  }
  return walker.result()
}

class Walker {
  isGoingOn = true
  private _ended = false
  /** Counts everything new: a round without anything new is the last one. */
  private _news = 0
  private _newsBefore = 0
  private readonly _maps = new Map<string, Uint8Array>()
  /** The cells one arrives on, by map. */
  private readonly _entries = new Map<string, Set<number>>()
  /** Maps with something new to walk to. */
  private readonly _stale = new Set<string>()
  private readonly _met = new Set<ReachThing>()
  /** Whom a step takes away, or makes walk: no longer in the way, and to be met anywhere. */
  private readonly _moved = new Set<ReachThing>()
  private readonly _open = new Set<ReachThing>()
  private readonly _locked = new Set<ReachThing>()
  private readonly _tookAway = new Set<ReachThing>()
  private readonly _asked = new Map<WaitKey, Asked>()
  private readonly _askedOfMore = new Map<WaitKey, AskedOfMore>()
  private readonly _values: Map<string, Set<FlagValue>>
  /** Of the flag of {@link WalkOptions.up}: every value it can have while those plates are up. */
  private readonly _loose = new Set<FlagValue>()
  private readonly _counted = new Set<string>()
  private readonly _items = new Set<string>()
  private readonly _friends = new Set<string>()
  private readonly _talkedTo = new Set<string>()
  private readonly _doneTasks = new Set<string>()
  private readonly _answers = new Set<string>()
  /** What can be for the hero, an item or a task. A thing has its own flags on top, see {@link _possibleFor}. */
  private readonly _possible: Possible
  private readonly _own = new Map<string, OwnFlags>()
  private readonly _things: Map<string | null, ReachThing[]>
  private readonly _byPlacement: Map<string | null, ReachThing[]>
  private readonly _routines: ReadonlyMap<string, ActionData[]>

  constructor(
    private readonly _world: ReachWorld,
    private readonly _options: WalkOptions,
  ) {
    this._values = new Map(_world.flags.map(({ id, initial }) => [id, new Set([initial])]))
    for (const { id, initial } of _world.flags) if (id === _options.up?.flag) this._loose.add(initial)
    this._possible = {
      values: this._values,
      counted: this._counted,
      items: this._items,
      people: { 'comes-along': this._friends, 'talked-to': this._talkedTo },
      doneTasks: this._doneTasks,
      answers: this._answers,
    }
    this._things = Map.groupBy(_world.things, ({ place }) => place.mapId)
    this._byPlacement = Map.groupBy(_world.things, ({ place }) => place.placementId)
    this._routines = new Map((_world.project.routines ?? []).map(({ id, actions }) => [id, actions]))
    this._begin()
  }

  result(): Walked {
    return {
      ended: this._ended,
      maps: this._maps,
      met: this._met,
      open: this._open,
      locked: this._locked,
      tookAway: this._tookAway,
      asked: this._asked,
      askedOfMore: this._askedOfMore,
    }
  }

  /** The hero first, then who stands on the maps, in the order in which one gets there. */
  *thingsByMap(): Iterable<readonly ReachThing[]> {
    yield this._things.get(null) ?? []
    for (const mapId of [...this._maps.keys()]) yield this._things.get(mapId) ?? []
  }

  beginRound(): void {
    this._newsBefore = this._news
    this._asked.clear()
    this._askedOfMore.clear()
  }

  endRound(): void {
    for (const { id, use } of this._world.project.items ?? []) {
      if (!use || !this._items.has(id)) continue
      this._run(use.actions, { thing: null, place: { mapId: null, placementId: null, owner: { kind: 'item', id } } })
    }
    for (const { id, doneWhen } of this._world.project.tasks ?? []) {
      const place: UsagePlace = { mapId: null, placementId: null, owner: { kind: 'task', id } }
      if (!this._doneTasks.has(id) && this._can(doneWhen, { thing: null, place }, null)) this._add(this._doneTasks, id)
    }
    for (const thing of this._world.things) this._letThrough(thing)
    this.isGoingOn = this._news > this._newsBefore && (this._options.goesOn || !this._ended)
  }

  /** Walks over a map as far as it goes; `false` when there is nothing new on it. */
  flood({ id, data, walls }: ReachMap): boolean {
    if (!this._stale.delete(id)) return false
    const blocked = Uint8Array.from(walls)
    for (const thing of this._things.get(id) ?? []) {
      const cell = cellOf(data, thing.tileX, thing.tileY)
      if (cell < 0) continue
      const isShut = this._options.asItBegins ? this._mayBeInTheWay(thing) : this._isShut(thing)
      // An open gate takes away the wall that is painted under it.
      if (isShut) blocked[cell] = 2
      else if (thing.isGate && blocked[cell] !== 2) blocked[cell] = 0
    }
    const reached = this._maps.get(id) as Uint8Array
    const queue = [...(this._entries.get(id) ?? [])]
    for (const cell of queue) reached[cell] = 1
    // Again from the start: what was shut may be open now.
    const seen = new Uint8Array(reached.length)
    for (const cell of queue) seen[cell] = 1
    for (let i = 0; i < queue.length; i++) {
      const cell = queue[i]
      const column = cell % data.columns
      for (const [x, y] of SIDES) {
        if (column + x < 0 || column + x >= data.columns) continue
        const next = cell + x + y * data.columns
        if (next < 0 || next >= reached.length || seen[next] || blocked[next]) continue
        seen[next] = 1
        reached[next] = 1
        queue.push(next)
      }
    }
    this._news++
    return true
  }

  /** Does everything the hero can do with `thing`, if they get to it. */
  visit(thing: ReachThing): void {
    const parts = [...thing.base, ...thing.states.flatMap((state) => state.components)]
    if (!this._isNear(thing, Math.max(1, nearTiles(parts))) && !this._isOverCounter(thing, parts)) return
    const { base, states, presence, place } = thing
    const teller = { thing, place }
    if (presence && !this._can(presence, teller, { kind: 'presence' })) return
    if (presence && this._isShut(thing)) this._askForItsEnd(presence, teller)
    const active = states.filter(({ id, when }) => !when || this._can(when, teller, { kind: 'state', state: id }))
    const components = [...base, ...active.flatMap((state) => state.components)]
    const modes = components.flatMap(({ type, on }) => (type === 'trigger' ? [on] : []))
    if (modes.length > 0 && modes.every((mode) => mode === 'none')) return
    const within = isSteppedOn(components, modes) ? 0 : nearTiles(components) || 1
    if (!this._isNear(thing, within) && !this._isOverCounter(thing, components)) return
    this._add(this._met, thing)
    this._add(this._talkedTo, place.owner.id)
    for (const component of components) this._use(component, thing)
    if (isDoor(thing)) this._goThrough(thing, active)
  }

  private _begin(): void {
    const { startMapId, startsAt, maps, things, project } = this._world
    const data = maps.get(startMapId)?.data as MapData
    const starts = things.filter(
      ({ place, base }) => place.mapId === startMapId && base.some(({ type }) => type === 'spawn-point'),
    )
    // Without a start the game begins where one comes in through a door, else near the middle.
    const doors = waysInto(
      findArrivals(
        { entityLibrary: project.entityLibrary },
        [...maps.values()].map((map) => map.data),
      ),
      startMapId,
      { startMapId, mapIds: (project.maps ?? []).map(({ id }) => id) },
    )
    const cells = starts.length > 0 ? starts : [...doors, ...(startsAt ? [startsAt] : [])]
    for (const { tileX, tileY } of cells) this._enter(data.id, tileX, tileY)
    for (const thing of things) this._letThrough(thing)
  }

  private _enter(mapId: string, tileX: number, tileY: number): void {
    const map = this._world.maps.get(mapId)
    if (!map) return
    const cell = cellOf(map.data, tileX, tileY)
    if (cell < 0) this._openUp(mapId)
    else this._addEntry(map, cell)
  }

  /** Lets the hero be everywhere on a map: nobody can say where they come out. */
  private _openUp(mapId: string): void {
    const map = this._world.maps.get(mapId)
    if (map) for (let cell = 0; cell < map.walls.length; cell++) this._addEntry(map, cell)
  }

  private _addEntry({ id, walls }: ReachMap, cell: number): void {
    if (!this._maps.has(id)) this._maps.set(id, new Uint8Array(walls.length))
    const entries = this._entries.get(id) ?? new Set()
    this._entries.set(id, entries)
    if (entries.has(cell)) return
    entries.add(cell)
    this._stale.add(id)
    this._news++
  }

  /** Whether the hero can be `within` so many tiles of it: 0 is on it, 1 right beside it. */
  private _isNear(thing: ReachThing, within: number): boolean {
    const { place, tileX, tileY } = thing
    if (place.mapId === null) return true
    const reached = this._maps.get(place.mapId)
    const map = this._world.maps.get(place.mapId)
    if (!reached || !map) return false
    if (this._options.asItBegins) {
      if (thing.startsAlone) return false
    } else if (thing.roams || this._moved.has(thing) || thing.startsAlone) return true
    const isReached = (x: number, y: number) => reached[cellOf(map.data, x, y)] === 1
    for (let y = tileY - within; y <= tileY + within; y++) {
      for (let x = tileX - within; x <= tileX + within; x++) if (isReached(x, y)) return true
    }
    return false
  }

  /** Whether the hero gets to a place from where they talk to it over a counter. */
  private _isOverCounter({ place, tileX, tileY }: ReachThing, components: readonly ComponentData[]): boolean {
    const map = this._world.maps.get(place.mapId ?? '')
    const reached = this._maps.get(place.mapId ?? '')
    if (!map || !reached || !canAnswerOverCounter(components)) return false
    const groundAt = (at: TileCoord): CounterGround => {
      const cell = cellOf(map.data, at.tileX, at.tileY)
      if (cell < 0) return 'wall'
      return map.counters[cell] ? 'counter' : map.walls[cell] ? 'wall' : 'free'
    }
    return placesOverCounter({ tileX, tileY }, groundAt).some((at) => reached[cellOf(map.data, at.tileX, at.tileY)])
  }

  /** Whether it is still in the way. */
  private _isShut(thing: ReachThing): boolean {
    return (thing.isGate || thing.isInTheWay) && !this._open.has(thing)
  }

  /** Whether it is there only at times, and now or by now not. */
  private _canBeGone({ presence, place }: ReachThing): boolean {
    if (!presence || this._options.asItBegins) return false
    const canEnd = (leaf: ConditionLeaf) => this._canEnd(leaf, place.placementId)
    if (!('type' in presence)) return canEnd(presence)
    if (presence.type === 'all') return presence.of.some(canEnd)
    if (presence.type === 'any') return presence.of.every(canEnd)
    if (presence.type === 'not') return this._leafCan(presence.of, place.placementId)
    return canEnd(presence)
  }

  /** Whether `leaf` can be false, now or by now. In doubt it can. */
  private _canEnd(leaf: ConditionLeaf, asker: string | null): boolean {
    const awaited = oppositeOf(leaf)
    if (awaited) return this._leafCan(awaited, asker)
    if (!('flag' in leaf)) return true
    const possible = this._possibleFor(asker)
    const values = possible.values.get(leaf.flag)
    if (!values || possible.counted.has(leaf.flag)) return true
    return [...values].some((value) => !evaluateCondition(leaf, { flags: { [leaf.flag]: value }, bag: {}, gold: 0 }))
  }

  /** Writes down what would take away somebody who is in the way as long as that has not happened. */
  private _askForItsEnd(presence: Condition, { thing, place }: Teller): void {
    if (this._options.asItBegins) return
    const awaited =
      'type' in presence && presence.type === 'not'
        ? [presence.of]
        : conditionLeaves(presence).flatMap((leaf) => oppositeOf(leaf) ?? [])
    for (const leaf of awaited) this._ask(leaf, { thing, place }, { kind: 'presence' })
  }

  /** Opens what can be opened by now. */
  private _letThrough(thing: ReachThing): void {
    if (!this._isShut(thing)) return
    const isKeptShut = this._options.shut?.has(thing) === true
    const opens =
      !isKeptShut &&
      thing.states.some(
        ({ when, components }) =>
          components.some(({ type, blocking }) => type === 'collision' && blocking === false) &&
          (!when || this._holds(when, thing.place.placementId)),
      )
    if (!opens && !this._moved.has(thing) && !this._canBeGone(thing)) return
    this._add(this._open, thing)
    if (thing.place.mapId !== null && this._maps.has(thing.place.mapId)) this._stale.add(thing.place.mapId)
  }

  /** Whether it can keep the hero from its tile, or do something to them there. */
  private _mayBeInTheWay(thing: ReachThing): boolean {
    if (this._open.has(thing)) return false
    const blocks = thing.base.some(({ type, blocking }) => type === 'collision' && blocking !== false)
    const modes = thing.base.flatMap(({ type, on }) => (type === 'trigger' ? [on] : []))
    return (
      blocks || (modes.some((mode) => BY_STEPPING.has(mode)) && !thing.base.some(({ type }) => type === 'teleport'))
    )
  }

  private _use(component: ComponentData, thing: ReachThing): void {
    for (const id of itemsOf(component)) this._add(this._items, id)
    const { type, actions } = component
    if (type === 'actions' && Array.isArray(actions)) this._run(actions, { thing, place: thing.place })
  }

  /** Takes the hero to where a door leads, unless it is locked by now. */
  private _goThrough(door: ReachThing, active: ReachThing['states']): void {
    const can = (condition: Condition) => this._holds(condition, door.place.placementId)
    const isExact = this._options.asItBegins
    const ways = this._options.shut?.has(door)
      ? []
      : waysThrough(door, active, { can, isExact, routines: this._routines })
    if (ways.length === 0) this._locked.add(door)
    else this._locked.delete(door)
    for (const { targetMapId, targetTileX, targetTileY } of ways) {
      this._enter(String(targetMapId), Number(targetTileX), Number(targetTileY))
    }
  }

  private _run(
    list: readonly ActionData[],
    teller: Teller,
    path: readonly PathStep[] = [],
    called = new Set<string>(),
  ) {
    for (const action of list) {
      const into = (body: string, inner: readonly ActionData[]) =>
        this._run(inner, teller, [...path, { action: action.id, body }], called)
      switch (action.type) {
        case 'if':
          if (this._can(action.condition, teller, { kind: 'step', place: { path, action: action.id } })) {
            into('then', action.then)
          }
          if (action.otherwise) into('otherwise', action.otherwise)
          break
        case 'repeat':
          into('actions', action.actions)
          break
        case 'ask':
          for (const option of action.options) {
            this._answer(action, option.id, teller)
            into(option.id, option.actions)
          }
          break
        case 'call-routine': {
          const actions = this._routines.get(action.routineId)
          // Once for each list is enough: what is new by then comes round again. Routines that call each other
          // several times would otherwise take for ever.
          if (!actions || called.has(action.routineId)) break
          called.add(action.routineId)
          const owner = { kind: 'routine', id: action.routineId } as const
          const place = { mapId: null, placementId: null, owner }
          this._run(actions, { ...teller, place }, [], called)
          break
        }
        default:
          this._do(action, teller.thing)
      }
    }
  }

  /** The game remembers the answer before what follows it begins. */
  private _answer(ask: Extract<ActionData, { type: 'ask' }>, optionId: string, { thing, place }: Teller): void {
    const { kind, id } = place.owner
    const askedBy = kind === 'routine' ? { kind, id } : thing && askerAt(this._world, thing, ask)
    if (askedBy) this._add(this._answers, answerId({ type: 'answered', askedBy, askId: ask.id, optionId }))
  }

  private _do(
    action: Exclude<ActionData, { type: BlockAction['type'] | 'call-routine' }>,
    teller: ReachThing | null,
  ): void {
    if (this._options.asItBegins && action.type !== 'teleport') return
    switch (action.type) {
      case 'end-game':
        if (!this._ended) this._news++
        this._ended = true
        break
      case 'teleport':
        if (teller) this._tookAway.add(teller)
        this._enter(action.targetMapId, action.targetTileX, action.targetTileY)
        break
      case 'give-item':
        this._add(this._items, action.itemId)
        break
      case 'set-flag': {
        const values = this._ownOf(teller, action.flag)?.values ?? this._values.get(action.flag)
        if (values) this._add(values, action.value)
        if (action.flag === this._options.up?.flag && !(teller && this._options.up.plates.has(teller))) {
          this._add(this._loose, action.value)
        }
        break
      }
      case 'change-counter': {
        const own = this._ownOf(teller, action.flag)
        if (own && !own.isCounted) this._news++
        if (own) own.isCounted = true
        else this._add(this._counted, action.flag)
        break
      }
      case 'go-away':
      case 'friend-join':
      case 'move-route':
        if (action.type === 'move-route' && this._isTheHero(action.target, teller)) {
          if (action.throughWalls) for (const id of this._mapsOf(teller)) this._openUp(id)
          break
        }
        for (const thing of this._targets(action.target, action.targetPlacementId, teller)) {
          this._add(this._moved, thing)
          if (action.type === 'friend-join') this._add(this._friends, thing.place.owner.id)
        }
        break
      // These open no way. A new kind of step does not compile until somebody has decided here what it does.
      case 'show-text':
      case 'take-item':
      case 'change-gold':
      case 'heal':
      case 'equip':
      case 'unequip':
      case 'open-bag':
      case 'save-game':
      case 'play-sfx':
      case 'show-sign':
      case 'leave-trace':
      case 'change-music':
      case 'change-mood':
      case 'wait':
      case 'camera-look-at':
      case 'friend-leave':
      case 'stop':
        break
      default:
        action satisfies never
    }
  }

  private _isTheHero(target: string, teller: ReachThing | null): boolean {
    return target === 'player' || (target === 'this' && (!teller || teller.place.mapId === null))
  }

  /** Where a list can run: on the map of its thing, or anywhere. */
  private _mapsOf(teller: ReachThing | null): string[] {
    return teller?.place.mapId ? [teller.place.mapId] : [...this._maps.keys()]
  }

  private _targets(target: string, placementId: string | undefined, teller: ReachThing | null): ReachThing[] {
    if (target === 'placement') return (placementId && this._byPlacement.get(placementId)) || []
    return teller && teller.place.mapId !== null ? [teller] : []
  }

  private _add<T>(to: Set<T>, one: T): void {
    if (to.has(one)) return
    to.add(one)
    this._news++
  }

  /** What `thing` remembers for itself of `flag`; `undefined` when that is remembered once for all. */
  private _ownOf(thing: ReachThing | null, flag: string): OwnFlag | undefined {
    const placementId = thing?.place.placementId
    if (!placementId || !this._world.ownFlags.has(flag)) return undefined
    const own = this._own.get(placementId) ?? new Map<string, OwnFlag>()
    this._own.set(placementId, own)
    const kept = own.get(flag) ?? { values: new Set<FlagValue>(), isCounted: false }
    own.set(flag, kept)
    return kept
  }

  private _possibleFor(placementId: string | null): Possible {
    const { up } = this._options
    const all = this._withOwn(placementId)
    if (!up || placementId !== up.door.place.placementId) return all
    return { ...all, values: { get: (id) => (id === up.flag ? this._loose : all.values.get(id)) } }
  }

  private _withOwn(placementId: string | null): Possible {
    const own = placementId === null ? undefined : this._own.get(placementId)
    if (!own) return this._possible
    return {
      ...this._possible,
      values: {
        get: (id) => {
          const [all, its] = [this._values.get(id), own.get(id)?.values]
          return all && its ? all.union(its) : all
        },
      },
      counted: { has: (id) => this._counted.has(id) || !!own.get(id)?.isCounted },
    }
  }

  private _leafCan(leaf: ConditionLeaf, asker: string | null): boolean {
    if (this._options.granted?.has(waitKeyOf(this._world, leaf, asker))) return true
    if ('atLeast' in leaf && leaf.equals !== false && leaf.atLeast > (this._options.players ?? leaf.atLeast))
      return false
    return leafCan(leaf, this._world.known, this._possibleFor(asker))
  }

  private _holds(condition: Condition, asker: string | null): boolean {
    if (!this._options.asItBegins) return conditionCan(condition, (leaf) => this._leafCan(leaf, asker))
    return evaluateCondition(condition, conditionStateFor(this._world.beginning, asker, EMPTY_HELD))
  }

  /** Whether `condition` can be true by now; what it still waits for is written down. */
  private _can(condition: Condition, { thing, place }: Teller, row: LinkRow | null): boolean {
    if (this._holds(condition, thing?.place.placementId ?? null)) return true
    for (const leaf of conditionLeaves(condition)) this._ask(leaf, { thing, place }, row)
    return false
  }

  /** Writes down that somebody waits for `leaf`, unless it can be true by now. */
  private _ask(leaf: ConditionLeaf, { thing, place }: Teller, row: LinkRow | null): void {
    const asker = thing?.place.placementId ?? null
    if ('amount' in leaf || this._leafCan(leaf, asker)) return
    const key = waitKeyOf(this._world, leaf, asker)
    if ('atLeast' in leaf) {
      if (!this._askedOfMore.has(key)) this._askedOfMore.set(key, { atLeast: leaf.atLeast, place })
    } else if (!this._asked.has(key)) this._asked.set(key, { leaf, place, asker, row })
  }
}

/** What "not yet" waits for: the same with a yes. `null` for every other leaf. */
const oppositeOf = (leaf: ConditionLeaf): ConditionLeaf | null =>
  'equals' in leaf && leaf.equals === false ? { ...leaf, equals: true } : null

/** From how many tiles away it waits for a hero to come near; 0 when it does not. */
export function nearTiles(components: readonly ComponentData[]): number {
  return Math.max(
    0,
    ...components.flatMap(({ type, on, tiles }) =>
      type === 'trigger' && on === 'near' ? [typeof tiles === 'number' ? tiles : NEAR_TILES] : [],
    ),
  )
}

/** Whether something happens there only once the hero stands on it. Onto one that is in the way nobody steps. */
export function isSteppedOn(components: readonly ComponentData[], modes: readonly unknown[]): boolean {
  if (modes.length === 0 || !modes.every((mode) => BY_STEPPING.has(mode))) return false
  return !components.some(({ type, blocking }) => type === 'collision' && blocking !== false)
}
