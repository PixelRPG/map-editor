// combat-boundary-ok: 2026-12-30, removed when how long somebody blinks is told by a neutral component
import type { Actor, Entity, Scene } from 'excalibur'
import {
  type ActionRunComponent,
  CameraFocusComponent,
  CarriesComponent,
  CompanionComponent,
  ControlLockComponent,
  DroppedThingComponent,
  FigureComponent,
  GameOverStateComponent,
  InvulnerableUntilComponent,
  MenuStateComponent,
  MoveRouteComponent,
  NpcWalkComponent,
  PausedComponent,
  PlacementIdComponent,
  PlayerActorComponent,
  PlayerComponent,
  SitsOutComponent,
  StatsRuntimeComponent,
  TileTransformComponent,
  TitleStateComponent,
  TriggerFiredComponent,
} from '../components/index.ts'
import type { MapData } from '../types/data/index.ts'
import { isPosed } from '../services/figure-points.ts'
import { topMenuPage } from '../services/menu-state.ts'
import { KNOCK_PAGE } from '../services/other-devices-menu.ts'
import { seatsOf } from '../services/seats.ts'
import { nameOfSeat, type Seat } from '../utils/seats.ts'
import { skippableRun } from '../services/skip-offer.ts'
import { playsElsewhere } from '../services/who-is-elsewhere.ts'
import { whoseTurn } from '../services/whose-turn.ts'
import { combatSession } from '../utils/combat.ts'
import { playerNumbers } from '../utils/players.ts'
import { SessionState } from '../utils/session-state.ts'
import { BodyKeys, type ThingsSince } from './body-keys.ts'
import type { Cast, LedSkip, OtherBody, Place, View } from './messages.ts'

/** What is known of a thing that is placed on the map. */
const IS_THERE = 1
const HAS_FIRED = 2

/**
 * Reads out of a scene who is there, where they are, and what holds the
 * picture, in the words of `messages.ts`. Changes nothing in it. A body is named by its
 * place in the map file, by its player or by where it lives, never by the
 * id the running engine gave it.
 */
export class SceneWatch {
  private readonly keys: BodyKeys
  /** Where the map has each thing, by its id there. */
  private readonly homes = new Map<string, { x: number; y: number }>()
  /** Those whose place is told: whoever was ever somewhere else, or looked anywhere. */
  private readonly lively = new Set<number>()
  private readonly otherKeys = new WeakMap<Entity, number>()
  /** Of the things that were placed after the numbers were given, by their id: a body built anew is the same thing. */
  private readonly lateKeys = new Map<string, number>()
  private nextKey: number
  /** For each placed thing {@link IS_THERE} and {@link HAS_FIRED}; two of them, to compare without making a new one. */
  private things: Uint8Array
  private thingsBefore: Uint8Array
  private others: readonly OtherBody[] = []
  private othersFired: readonly number[] = []
  private othersBefore = ''
  private viewBefore = ''
  private focusBefore: CameraFocusComponent | null = null
  private readonly runNumbers = new WeakMap<ActionRunComponent, number>()
  private lastRunNumber = 0

  constructor(
    readonly scene: Scene,
    private readonly map: MapData,
  ) {
    this.keys = new BodyKeys(map)
    this.nextKey = this.keys.size
    this.things = new Uint8Array(this.keys.size)
    this.thingsBefore = new Uint8Array(this.keys.size)
    this.readHomes()
  }

  /**
   * Somebody built on the map while the run goes on. A thing may be another body now and have
   * another home, so who is there is said again: whoever looks on has to find theirs anew.
   */
  mapChanged(): void {
    this.readHomes()
    this.othersBefore = ''
  }

  private readHomes(): void {
    const { map } = this
    this.homes.clear()
    for (const { id, tileX, tileY } of map.objectPlacements ?? []) {
      this.homes.set(id, { x: (tileX + 0.5) * map.tileWidth, y: (tileY + 0.5) * map.tileHeight })
    }
  }

  /** Who is there, when that is something else than at the last question, or the map was changed since ({@link mapChanged}). */
  newCast(): Cast | null {
    this.count()
    const others = JSON.stringify([this.others, this.othersFired, playsElsewhere(this.scene)])
    const isSame = others === this.othersBefore && this.things.every((thing, key) => thing === this.thingsBefore[key])
    this.othersBefore = others
    this.thingsBefore.set(this.things)
    return isSame ? null : this.castNow()
  }

  /** What was built on the map since the numbers of its things were given, for whoever comes in now. */
  since(): ThingsSince | null {
    return this.keys.since(this.map)
  }

  cast(): Cast {
    this.count()
    return this.castNow()
  }

  /** What holds the picture, when that is something else than at the last question. */
  newView(): View | null {
    const view = this.view()
    const focus = SessionState.get(this.scene, CameraFocusComponent)
    // How long the camera still needs says only how old the wish is; the same place wished for again is a new wish.
    const now = JSON.stringify({ ...view, focus: focus !== null })
    if (now === this.viewBefore && focus === this.focusBefore) return null
    this.focusBefore = focus
    this.viewBefore = now
    return view
  }

  view(): View {
    const { scene } = this
    const focus = SessionState.get(scene, CameraFocusComponent)
    const isTitle = SessionState.get(scene, TitleStateComponent) !== null
    const isOver = SessionState.get(scene, GameOverStateComponent) !== null
    const isPaused = !isTitle && !isOver && SessionState.get(scene, PausedComponent) !== null
    const menu = SessionState.get(scene, MenuStateComponent)
    const isAsked = isPaused && menu !== null && topMenuPage(menu).id === KNOCK_PAGE
    const turn = whoseTurn(scene)
    const skip = this.skip()
    return {
      focus: focus && {
        tileX: focus.tileX,
        tileY: focus.tileY,
        easeMs: Math.round(Math.max(0, focus.easeMs - focus.elapsedMs)),
      },
      isLocked: SessionState.get(scene, ControlLockComponent) !== null,
      isPaused,
      ...(isAsked && { isAsked }),
      isTitle,
      ...(turn !== null && { turn }),
      ...(skip && { skip }),
    }
  }

  /** The list that can be skipped now, by a number of its own. */
  skip(): LedSkip | null {
    // Whatever holds the players up has their keys, and most of the time nothing does.
    if (!SessionState.get(this.scene, ControlLockComponent)) return null
    const run = skippableRun(this.scene.world.entities)
    if (!run) return null
    const number = this.runNumbers.get(run) ?? ++this.lastRunNumber
    this.runNumbers.set(run, number)
    return { number, isWorth: run.worthSkipping }
  }

  /** Where everybody is who does not stand where the file has them. */
  places(): Place[] {
    const { nowMs } = combatSession(this.scene)
    const all: Place[] = []
    for (const body of this.scene.world.entities) {
      if (!body.isActive) continue
      const key = this.keyOf(body)
      if (key === null || !this.isLively(body as Actor, key)) continue
      all.push({ ...placeOf(body as Actor, key, nowMs), carries: this.carriedBy(body) })
    }
    return all
  }

  private castNow(): Cast {
    const away: number[] = []
    const fired = [...this.othersFired]
    this.things.forEach((thing, key) => {
      if ((thing & IS_THERE) === 0) away.push(key)
      else if ((thing & HAS_FIRED) !== 0) fired.push(key)
    })
    const elsewhere = playsElsewhere(this.scene)
    return { away, others: this.others, fired, ...(elsewhere.length > 0 && { elsewhere }) }
  }

  private count(): void {
    this.things.fill(0)
    const others: OtherBody[] = []
    const fired: number[] = []
    const seats = seatsOf(this.scene.engine)
    for (const body of this.scene.world.entities) {
      if (!body.isActive) continue
      const key = this.keyOf(body)
      if (key === null) continue
      const hasFired = body.has(TriggerFiredComponent)
      const is = whatItIs(body, seats) ?? { thing: body.get(PlacementIdComponent)?.id ?? '' }
      if (key < this.keys.size) this.things[key] = IS_THERE + (hasFired ? HAS_FIRED : 0)
      else {
        others.push({ key, is })
        if (hasFired) fired.push(key)
      }
    }
    this.others = others
    this.othersFired = fired
  }

  private keyOf(body: Entity): number | null {
    if (whatItIs(body)) {
      const known = this.otherKeys.get(body)
      if (known !== undefined) return known
      this.otherKeys.set(body, this.nextKey)
      return this.nextKey++
    }
    const id = body.get(PlacementIdComponent)?.id
    if (id === undefined) return null
    const key = this.keys.keyOf(id) ?? this.lateKeys.get(id)
    // Whatever the map does not have is told by nobody, as ever.
    if (key !== undefined || !this.homes.has(id)) return key ?? null
    // It was placed while the run went on, so it has no number of the map.
    this.lateKeys.set(id, this.nextKey)
    return this.nextKey++
  }

  private carriedBy(hero: Entity): Place['carries'] {
    const { thing, isInReach = false, canBeThrown = false } = hero.get(CarriesComponent) ?? {}
    const key = thing && this.keyOf(thing)
    if (key === null || key === undefined) return null
    // It may be put down where the map has it, and whoever saw it over a head has to hear where it is.
    this.lively.add(key)
    return { key, isInReach, canBeThrown }
  }

  private isLively(body: Actor, key: number): boolean {
    const id = body.get(PlacementIdComponent)?.id ?? ''
    // A thing of the map has a home there, also one that was placed after the numbers were given.
    const isOfMap = key < this.keys.size || this.lateKeys.get(id) === key
    if (!isOfMap || this.lively.has(key)) return true
    const home = this.homes.get(id)
    const stats = body.get(StatsRuntimeComponent)
    const isAtHome = home?.x === body.pos.x && home.y === body.pos.y
    if (isAtHome && !body.get(FigureComponent)?.facing && (!stats || stats.hp === stats.maxHp)) return false
    this.lively.add(key)
    return true
  }
}

/** What a body is that the file of the map does not have as it is; `null` for one it has. */
function whatItIs(body: Entity, seats: readonly Seat[] = []): OtherBody['is'] | null {
  const hero = body.get(PlayerComponent)
  // Where nobody was seated there is only the first.
  if (hero) {
    const level = body.get(StatsRuntimeComponent)?.level
    const { playerId } = hero
    const seat = seats.find((one) => one.playerId === playerId)
    const name = seat && nameOfSeat(seat)
    const number = playerNumbers(seats).get(playerId) ?? 1
    return { hero: playerId, number, ...(level !== undefined && { level }), ...(name !== undefined && { name }) }
  }
  const friend = body.get(CompanionComponent)
  if (friend) return { friend: friend.home, hasLeft: !friend.following }
  const drop = body.get(DroppedThingComponent)
  return drop ? { drop: drop.thing } : null
}

function placeOf(body: Actor, key: number, fightMs: number): Omit<Place, 'carries'> {
  const hero = body.get(PlayerActorComponent)
  const figure = body.get(FigureComponent)
  const at = body.get(TileTransformComponent)
  const stats = body.get(StatsRuntimeComponent)
  const until = body.get(InvulnerableUntilComponent)
  return {
    key,
    x: body.pos.x,
    y: body.pos.y,
    facing: hero?.facing ?? figure?.facing ?? null,
    walks: hero ? hero.currentRole.startsWith('walk') : (figure?.moving ?? false),
    posed: !hero && isPosed(body),
    onFoot: body.has(NpcWalkComponent) || body.has(CompanionComponent) || body.has(MoveRouteComponent),
    tileX: hero?.lastTileX ?? at?.tileX ?? 0,
    tileY: hero?.lastTileY ?? at?.tileY ?? 0,
    hearts: stats && (hero || stats.hp < stats.maxHp) ? { hp: stats.hp, maxHp: stats.maxHp } : null,
    blinkMs: until?.isShown ? Math.max(0, until.untilMs - fightMs) : 0,
    restMs: Math.max(0, body.get(SitsOutComponent)?.leftMs ?? 0),
  }
}
