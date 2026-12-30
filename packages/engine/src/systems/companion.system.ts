import type { BodyName } from '../types/body-name.ts'
import { isBody, sayMoved } from '../services/body-name.ts'
import {
  Actor,
  type Entity,
  type EventEmitter,
  type Query,
  type Scene,
  System,
  SystemType,
  type World,
} from 'excalibur'
import { whose } from '../services/hero-arrival.ts'
import { hasHeroInRun, heroesIn, heroOf, sitsOut, standingHeroes } from '../services/heroes.ts'
import { whoLeadsOn } from '../services/sitting-out.ts'
import { CollisionComponent } from '../components/collision.component.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { GroundEffectComponent } from '../components/ground-effect.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import { NpcWalkComponent } from '../components/npc-walk.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { TriggerComponent } from '../components/trigger.component.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { type FriendRecord, friendsOf, isSameFriend } from '../format/save-record.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { TileCoord } from '../services/actor-tile.ts'
import { buildFriend, comeAlong } from '../services/build-friend.ts'
import { standFigure, turnFigure, walkFigure } from '../services/figure-picture.ts'
import { type FindPlacement, friendsOfPlayer } from '../services/friend-home.ts'
import {
  followHero,
  friendLine,
  type HeroStep,
  isLineFullFor,
  isSameTile,
  MAX_FRIENDS,
} from '../services/friend-line.ts'
import { rememberHome } from '../services/home-tile.ts'
import { isTileOpen, isWaterToSwim } from '../services/tile-entry.ts'
import { adjacentTile } from '../services/trigger-at.ts'
import { placementById } from '../services/map-lookup.ts'
import {
  type EntityDefinition,
  type Facing,
  type LocalizedText,
  nameText,
  type ProjectLanguages,
  textLanguages,
} from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { pickFacing } from '../utils/player-input.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** How long a friend is without a step before its feet stop: longer than the gap between two of the hero's tiles. */
const STAND_AFTER_MS = 80
/** With tiles to catch up on it walks up to twice as fast as the hero. */
const HURRY_PER_TILE = 0.5
const HURRY_TILES = 2

/** The sides of a hero by where they look, without the one ahead. */
const BESIDE: Readonly<Record<Facing, readonly Facing[]>> = {
  down: ['up', 'left', 'right'],
  up: ['down', 'left', 'right'],
  left: ['right', 'up', 'down'],
  right: ['left', 'up', 'down'],
}

/** What the system needs; the runtime context of a game system has it all. */
export interface CompanionWorld {
  readonly events: EventEmitter<EngineEventMap>
  readonly mapResource: MapResource
  readonly entityLibrary: readonly EntityDefinition[]
  readonly componentRegistry: ComponentSpecRegistry
  readonly localPlayerId: string
  readonly languages?: ProjectLanguages
  readonly plainTextLanguage?: string
  readonly findPlacement?: FindPlacement
}

/** Whom a goodbye is for, whoever they walk with; both absent = everybody. */
type Goodbye = Pick<EngineEventMap[EngineEvent.FRIEND_LEAVE_REQUESTED], 'entityId' | 'person'>

/**
 * The friends who come along with the heroes, each behind whoever asked them,
 * one behind the other. {@link MAX_FRIENDS} at most, all lines together.
 *
 * The first steps onto the tile the hero has just left, the second onto the one
 * the first has left, and so on (`followHero`). So nobody needs a way finder or
 * meets a wall. They block nobody (`SolidThingSystem`), so a hero who turns
 * back changes places with whoever they step onto.
 *
 * **Whatever moves the hero**, a friend follows the tiles they were on: their
 * own steps, a scene, a push. Where nobody stepped (a run begins, a door, a
 * loaded save: `PLAYER_ARRIVED`) they are put around the hero, one step off, and
 * whoever finds no room there on the hero's tile, behind them.
 *
 * **A player who stops leaves nobody behind:** their friends go on with the first
 * hero. So do those of a player in a loaded save who does not play now.
 *
 * **Those of a player who sits out** go along with whoever that player comes back
 * beside, behind the friends there, and fight on.
 *
 * **It has one body, wherever it is.** On every map, its own included, it is
 * built here on arrival; `MapScene` leaves its place at home empty. So its
 * trigger, its list and its solid tile are where it is, and a scene that names
 * it by id finds it at the hero's side.
 *
 * **A move route goes first.** A scene that walks the friend leaves it where it
 * ends; with the hero's next step it goes back the way it came.
 *
 * After a goodbye it stands where it is until the next door. That is no state
 * of its own: the record has forgotten it, so the next map spawns it at home.
 */
export class CompanionSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private companions: Query<typeof CompanionComponent> | null = null

  constructor(private readonly game: CompanionWorld) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.companions = world.queryManager.createQuery([CompanionComponent])
    const { events } = this.game
    this.subscriptions.add(
      events.on(EngineEvent.PLAYER_ARRIVED, ({ playerId }) => this.arrive(scene, playerId)),
      events.on(EngineEvent.PLAYER_TILE_CHANGED, ({ playerId, tileX, tileY, previous }) => {
        if (!previous) return
        for (const id of [playerId, ...whoGoesAlong(scene, playerId)]) {
          this.follow(id, { previous: { ...previous }, now: { tileX, tileY } })
        }
      }),
      events.on(EngineEvent.NPC_TILE_CHANGED, ({ who }) => this.followScene(who)),
      events.on(EngineEvent.FRIEND_JOIN_REQUESTED, ({ entityId, playerId, helps }) => {
        const entity = world.entityManager.getById(entityId)
        if (entity instanceof Actor) this.join(scene, playerId, entity, helps === true)
      }),
      events.on(EngineEvent.FRIEND_LEAVE_REQUESTED, (who) => this.leave(scene, who)),
      // Who goes away for good comes along with nobody any more.
      events.on(EngineEvent.THING_REMOVED, ({ placementId }) => {
        const gone = this.line().find((friend) => friend.get(PlacementIdComponent)?.id === placementId)
        if (gone) this.leave(scene, { entityId: gone.id })
      }),
      // A walk that is skipped ends where a played one does, the friend's part of it too.
      events.on(EngineEvent.FRAME_SKIPPED, ({ elapsedMs }) => this.onUpdate(elapsedMs)),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.scene = null
    this.companions = null
  }

  public onUpdate(elapsedMs: number): void {
    this.takeOver()
    for (const friend of this.line()) this.move(friend, elapsedMs)
  }

  private move(friend: Actor, elapsedMs: number): void {
    const state = friend.get(CompanionComponent)
    const at = friend.get(TileTransformComponent)
    if (!state || !at || friend.has(MoveRouteComponent)) return
    if (!state.walking && !this.takeStep(friend, state, at)) {
      state.idleMs += elapsedMs
      if (state.idleMs >= STAND_AFTER_MS) standFigure(friend)
      return
    }
    state.idleMs = 0
    this.walk(friend, state, at, elapsedMs)
  }

  // ───────────────────────────────────────────────── coming and going

  private line(playerId?: string): Actor[] {
    return friendLine(this.companions?.entities ?? [], playerId)
  }

  /** Build those who come along with `playerId`, around their hero. */
  private arrive(scene: Scene, playerId: string): void {
    this.takeOver()
    const hero = heroOf(scene, playerId)
    const tile = standingOf(hero)
    if (!tile || this.line(playerId).length > 0) return
    const store = SessionState.get(scene, GameSaveStateComponent)
    const known = friendsOfPlayer(
      store?.record,
      playerId,
      (mapId, placementId) => this.find(mapId, placementId),
      this.game.entityLibrary,
    )
    const facing = hero?.get(PlayerActorComponent)?.facing
    const beside = this.roomBeside(scene, tile, facing)
    known.slice(0, MAX_FRIENDS - this.line().length).forEach((one, place) => {
      const friend = buildFriend(scene, one, beside[place] ?? tile, this.game, playerId)
      const state = friend.get(CompanionComponent)
      if (state) state.place = place
      if (facing) turnFigure(friend, this.game.mapResource, facing)
      scene.add(friend)
      sayMoved(this.game.events, friend)
    })
  }

  /** The friends of whoever has no hero in the run (any more) go on with the first one, in the save as well. */
  private takeOver(): void {
    const { scene } = this
    const { localPlayerId } = this.game
    const first = scene && heroOf(scene, localPlayerId)
    const tile = standingOf(first)
    if (!scene || !tile) return
    const isGone = (playerId: string) => playerId !== localPlayerId && !hasHeroInRun(scene, playerId)
    const players = SessionState.get(scene, GameSaveStateComponent)?.record.players ?? {}
    for (const [playerId, player] of Object.entries(players)) {
      const theirs = friendsOf(player)
      if (theirs.length === 0 || !isGone(playerId)) continue
      this.remember(scene, playerId, () => [])
      this.remember(scene, localPlayerId, (friends) => [...friends, ...theirs].slice(0, MAX_FRIENDS))
    }
    const left = this.line().filter((friend) => isGone(friend.get(CompanionComponent)?.playerId ?? localPlayerId))
    if (left.length === 0) return
    const beside = this.roomBeside(scene, tile, first?.get(PlayerActorComponent)?.facing)
    for (const [i, friend] of left.entries()) this.moveUpTo(friend, beside[i] ?? tile)
  }

  /** The last in the line of the first hero from now on. In a scene that walks it, it stays there for the moment. */
  private moveUpTo(friend: Actor, tile: TileCoord): void {
    const state = friend.get(CompanionComponent)
    const at = friend.get(TileTransformComponent)
    if (!state || !at) return
    state.place = this.line(this.game.localPlayerId).length
    state.playerId = this.game.localPlayerId
    state.trail = []
    state.post = null
    if (friend.has(MoveRouteComponent)) return
    this.stepTo(friend, state, at, tile, false)
    standFigure(friend)
  }

  /**
   * Where friends can stand around a hero who has just arrived: behind them
   * first, then at their sides, and not in their way. One step off, so the way
   * of the line begins on the tile of the hero as ever.
   */
  private roomBeside(scene: Scene, { tileX, tileY }: TileCoord, facing: Facing = 'down'): TileCoord[] {
    const { mapResource } = this.game
    const things = scene.world.entities.filter(
      (entity) => entity.has(TriggerComponent) || entity.has(CollisionComponent) || entity.has(CompanionComponent),
    )
    const isTaken = (tile: TileCoord) =>
      things.some((thing) => isSameTile(thing.get(TileTransformComponent) ?? undefined, tile)) ||
      standingHeroes(scene).some((hero) => isStandingOn(hero, tile))
    return BESIDE[facing]
      .map((side) => adjacentTile(tileX, tileY, side))
      .filter((at) => isTileOpen(mapResource, at.tileX, at.tileY) && !isTaken(at))
      .filter((at) => !isWaterToSwim(mapResource, at.tileX, at.tileY))
  }

  private join(scene: Scene, playerId: string, entity: Actor, helps: boolean): void {
    const known = entity.get(CompanionComponent)
    const lives = known?.home ?? this.homeOf(entity)
    const at = entity.get(TileTransformComponent)
    if (!lives || !at || entity.has(PlayerComponent)) return
    const { helps: helped = false, ...where } = lives
    if (known?.following && helped === helps) return
    const home: FriendRecord = helps ? { ...where, helps } : where
    if (known) known.home = home
    if (known?.following) {
      // Whoever asks again: they stay with the one they came along with.
      this.remember(scene, known.playerId ?? playerId, (friends) =>
        friends.map((friend) => (isSameFriend(friend, home) ? home : friend)),
      )
      return
    }
    if (isLineFullFor(entity, this.line())) return
    const { length: place } = this.line(playerId)
    if (known) {
      known.following = true
      known.playerId = playerId
      known.trail = []
      known.waits = false
    } else {
      rememberHome(entity)
      // A round it walks is over. Between two tiles it still gets to the one it has taken, by the steps of this system.
      entity.removeComponent(NpcWalkComponent, true)
      comeAlong(entity, home, this.nameOf(home), this.game.mapResource, playerId)
      const state = entity.get(CompanionComponent)
      if (state) state.walking = !this.isOnMiddle(entity, state, at)
    }
    const state = entity.get(CompanionComponent)
    if (state) state.place = place
    if (!entity.has(MoveRouteComponent)) entity.vel.setTo(0, 0)
    this.remember(scene, playerId, (friends) => this.withNew(friends, home))
    // Its tile is free from here on.
    sayMoved(this.game.events, entity)
  }

  private leave(scene: Scene, who: Goodbye): void {
    const { players = {} } = SessionState.get(scene, GameSaveStateComponent)?.record ?? {}
    for (const playerId of new Set([this.game.localPlayerId, ...Object.keys(players)])) {
      this.leaveLine(scene, playerId, who)
    }
  }

  private leaveLine(scene: Scene, playerId: string, { entityId, person }: Goodbye): void {
    const isMeant = (friend: Entity, home: FriendRecord) =>
      entityId === undefined ? person === undefined || home.entityId === person : friend.id === entityId
    const gone: FriendRecord[] = []
    const staying: CompanionComponent[] = []
    for (const friend of this.line(playerId)) {
      const state = friend.get(CompanionComponent)
      if (!state) continue
      if (!isMeant(friend, state.home)) {
        staying.push(state)
        continue
      }
      gone.push(state.home)
      state.following = false
      // Between two tiles it would stop with a foot in the air: it stands on the one it was going to.
      if (state.walking && !friend.has(MoveRouteComponent)) this.putOn(friend, state)
      state.trail = []
      state.post = null
      standFigure(friend)
    }
    if (gone.length > 0) {
      staying.forEach((state, place) => {
        // Whoever moves up goes with the hero's next step: the place is still taken by the one who said goodbye.
        if (state.place !== place) state.waits = true
        state.place = place
      })
    }
    this.remember(scene, playerId, (friends) =>
      entityId === undefined && person === undefined
        ? []
        : friends.filter((home) => home.entityId !== person && !gone.some((one) => isSameFriend(one, home))),
    )
  }

  /**
   * `friends` and one more. Somebody whom the author took away keeps their
   * name, in case they are put back, as long as there is a place for them.
   */
  private withNew(friends: readonly FriendRecord[], home: FriendRecord): FriendRecord[] {
    const all = [...friends.filter((known) => !isSameFriend(known, home)), home]
    const here = this.line().flatMap((friend) => friend.get(CompanionComponent)?.home ?? [])
    const isHere = (known: FriendRecord) => here.some((one) => isSameFriend(one, known))
    const others = here.filter((one) => !all.some((known) => isSameFriend(one, known)))
    return all.length + others.length <= MAX_FRIENDS ? all : all.filter(isHere)
  }

  private remember(
    scene: Scene,
    playerId: string,
    change: (friends: readonly FriendRecord[]) => readonly FriendRecord[],
  ): void {
    const store = SessionState.get(scene, GameSaveStateComponent)
    if (!store) return
    store.playerRecord(playerId)
    const changed = store.commit(({ players }) => {
      const mine = players[playerId]
      const [first, ...more] = change(friendsOf(mine))
      if (first) mine.friend = { ...first }
      else delete mine.friend
      if (more.length > 0) mine.moreFriends = more.map((friend) => ({ ...friend }))
      else delete mine.moreFriends
    })
    if (changed) SessionState.notifyMutation(scene, store)
  }

  /** Where somebody of this map lives; `null` for what the map does not have, like something an enemy dropped. */
  private homeOf(entity: Entity): FriendRecord | null {
    const mapId = this.game.mapResource.mapData?.id
    const placementId = entity.get(PlacementIdComponent)?.id
    const placement = mapId && placementId ? this.find(mapId, placementId) : undefined
    const definition = placement && resolvePlacementDefinition(placement, this.game.entityLibrary)
    if (!mapId || !placementId || !definition) return null
    if (!((entity.get(MovementComponent)?.tilesPerSec ?? 0) > 0)) return null
    return { mapId, placementId, entityId: definition.id }
  }

  private nameOf({ mapId, placementId }: FriendRecord): LocalizedText {
    const placement = this.find(mapId, placementId)
    const definition = placement && resolvePlacementDefinition(placement, this.game.entityLibrary)
    return definition ? nameText(definition, textLanguages(this.game)) : ''
  }

  private find(mapId: string, placementId: string) {
    const map = this.game.mapResource.mapData
    if (map?.id === mapId) return placementById(map, placementId)
    return this.game.findPlacement?.(mapId, placementId)
  }

  // ─────────────────────────────────────────────────────────── walking

  private follow(playerId: string, step: HeroStep): void {
    const states: CompanionComponent[] = []
    const on: TileCoord[] = []
    for (const friend of this.line(playerId)) {
      const state = friend.get(CompanionComponent)
      const at = friend.get(TileTransformComponent)
      if (!state || !at) continue
      states.push(state)
      on.push(at)
    }
    followHero(states, on, step)
  }

  /** A scene led a friend one tile on: that is the way back. */
  private followScene(who: BodyName): void {
    const friend = this.line().find((one) => isBody(one, who))
    const state = friend?.get(CompanionComponent)
    const at = friend?.get(TileTransformComponent)
    if (!friend || !state || !at) return
    if (at.tileX === state.lastTileX && at.tileY === state.lastTileY) return
    if (friend.has(MoveRouteComponent)) {
      state.trail.unshift({ tileX: state.lastTileX, tileY: state.lastTileY, isBack: true })
      state.walking = false
      state.waits = true
    }
    state.lastTileX = at.tileX
    state.lastTileY = at.tileY
  }

  /** Begin a step, to where it is needed or in the line. `false` = it stands. */
  private takeStep(friend: Actor, state: CompanionComponent, at: TileTransformComponent): boolean {
    const { post } = state
    if (!post) return !state.waits && this.takeNextTile(friend, state, at)
    if (isSameTile(post, at)) return false
    state.trail.unshift({ tileX: at.tileX, tileY: at.tileY, isBack: true })
    this.stepTo(friend, state, at, post, true)
    return true
  }

  /** Make the next tile of the trail its own. `false` = there is none for it. */
  private takeNextTile(friend: Actor, state: CompanionComponent, at: TileTransformComponent): boolean {
    const { trail } = state
    // A way that comes by here again later is cut short: every tile of it was walked, so none is a wall.
    const isNear = ({ tileX, tileY }: TileCoord) => Math.abs(tileX - at.tileX) + Math.abs(tileY - at.tileY) <= 1
    const shortcut = trail.findLastIndex(isNear)
    if (shortcut > 0) trail.splice(0, shortcut)
    if (isSameTile(trail[0], at)) trail.shift()
    const next = trail[0]?.isBack || trail.length > this.placeOf(state) ? trail.shift() : undefined
    if (!next) return false
    // A hero who was thrown over more than a tile in one frame left no way between.
    const isWay = next.isBack || Math.max(Math.abs(next.tileX - at.tileX), Math.abs(next.tileY - at.tileY)) <= 1
    this.stepTo(friend, state, at, next, isWay)
    return true
  }

  /** Make `tile` its own and walk there, or be there at once where nobody can walk between. */
  private stepTo(
    friend: Actor,
    state: CompanionComponent,
    at: TileTransformComponent,
    { tileX, tileY }: TileCoord,
    isWay: boolean,
  ): void {
    const [dx, dy] = [tileX - at.tileX, tileY - at.tileY]
    at.tileX = state.lastTileX = tileX
    at.tileY = state.lastTileY = tileY
    if (isWay) {
      state.walking = true
      walkFigure(friend, this.game.mapResource, pickFacing(dx, dy, 'down'))
    } else this.putOn(friend, state)
    sayMoved(this.game.events, friend)
  }

  /** Go on toward the tile it is on its way to, and over it to the next when the frame is long enough. */
  private walk(friend: Actor, state: CompanionComponent, at: TileTransformComponent, elapsedMs: number): void {
    const { width, height } = this.tileSize()
    let left = elapsedMs / 1000
    while (state.walking && left > 0) {
      const behind = Math.max(0, state.trail.length - this.placeOf(state))
      const speed = this.heroSpeed(state.playerId) * (1 + Math.min(behind, HURRY_TILES) * HURRY_PER_TILE)
      const dx = (at.tileX + 0.5) * width - friend.pos.x
      const dy = (at.tileY + 0.5) * height - (friend.pos.y + state.footOffsetY)
      const distance = Math.hypot(dx, dy)
      const step = Math.min(distance, speed * left)
      const share = distance > 0 ? step / distance : 1
      const footY = friend.pos.y + state.footOffsetY + dy * share
      state.footOffsetY = Math.min(state.fullFootOffsetY, state.footOffsetY + step)
      friend.pos.x += dx * share
      friend.pos.y = footY - state.footOffsetY
      left -= step / speed
      if (step < distance) return
      state.walking = false
      if (left > 0 && !state.post && !state.waits) this.takeNextTile(friend, state, at)
    }
  }

  /** How many go before it. The friends of somebody who sits out go behind those of whoever leads on. */
  private placeOf({ place, playerId }: CompanionComponent): number {
    const { scene } = this
    const hero = scene && heroOf(scene, playerId)
    if (!scene || !hero || !sitsOut(hero)) return place
    const all = heroesIn(scene)
    const before = [whoLeadsOn(scene), ...all.slice(0, all.indexOf(hero)).filter(sitsOut)]
    return before.reduce((sum, one) => sum + (one ? this.line(whose(one)).length : 0), place)
  }

  /** On the middle of its tile at once. */
  private putOn(friend: Actor, state: CompanionComponent): void {
    const at = friend.get(TileTransformComponent)
    if (!at) return
    const { width, height } = this.tileSize()
    state.footOffsetY = state.fullFootOffsetY
    friend.pos.x = (at.tileX + 0.5) * width
    friend.pos.y = (at.tileY + 0.5) * height - state.footOffsetY
    state.walking = false
  }

  private isOnMiddle({ pos }: Actor, { footOffsetY }: CompanionComponent, { tileX, tileY }: TileCoord): boolean {
    const { width, height } = this.tileSize()
    return pos.x === (tileX + 0.5) * width && pos.y + footOffsetY === (tileY + 0.5) * height
  }

  private heroSpeed(playerId: string | null): number {
    const hero = this.scene && heroOf(this.scene, playerId)
    const own = hero?.get(PlayerActorComponent)?.speedPxPerSec ?? 0
    // A hero who cannot walk can still be pushed.
    return (own > 0 ? own : this.tileSize().width) * (hero?.get(GroundEffectComponent)?.speedFactor ?? 1)
  }

  private tileSize(): { width: number; height: number } {
    const map = this.game.mapResource.mapData
    return {
      width: map?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE,
      height: map?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE,
    }
  }
}

/** The players who sit out and go along with the hero of `playerId` meanwhile. */
function whoGoesAlong(scene: Scene, playerId: string): string[] {
  const resting = heroesIn(scene).filter(sitsOut)
  if (resting.length === 0) return []
  const first = whoLeadsOn(scene)
  return first && whose(first) === playerId ? resting.map(whose) : []
}

/** The tile `hero` is known to be on, `null` before they were put on one. */
function standingOf(hero: Actor | null): TileCoord | null {
  const { lastTileX: tileX = null, lastTileY: tileY = null } = hero?.get(PlayerActorComponent) ?? {}
  return tileX === null || tileY === null ? null : { tileX, tileY }
}

/** Whether that is the tile `hero` is known to be on. */
function isStandingOn(hero: Actor, { tileX, tileY }: TileCoord): boolean {
  const pc = hero.get(PlayerActorComponent)
  return pc?.lastTileX === tileX && pc.lastTileY === tileY
}
