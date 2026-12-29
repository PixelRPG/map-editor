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
import { heroesIn, isHeroOf } from '../services/heroes.ts'
import { CollisionComponent } from '../components/collision.component.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import { GameSaveStateComponent, heldViewOf } from '../components/game-save-state.component.ts'
import { GroundEffectComponent } from '../components/ground-effect.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import { NpcWalkComponent } from '../components/npc-walk.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { TriggerComponent } from '../components/trigger.component.ts'
import { TriggerFiredComponent } from '../components/trigger-fired.component.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { buildPlacementEntity } from '../entity/spawn-placement.ts'
import { footOffsetOf } from '../entity/state-overlay.ts'
import { type FriendRecord, friendsOf, isSameFriend } from '../format/save-record.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { applyActorDepth } from '../services/actor-depth.ts'
import { footOffsetY, type TileCoord } from '../services/actor-tile.ts'
import { depthMap } from '../services/tile-cover.ts'
import { standFigure, turnFigure, walkFigure } from '../services/figure-picture.ts'
import { type FindPlacement, friendsOfPlayer, type KnownFriend } from '../services/friend-home.ts'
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

/** Whom a goodbye is for; both absent = everybody. */
type Goodbye = Pick<EngineEventMap[EngineEvent.FRIEND_LEAVE_REQUESTED], 'entityId' | 'person'>

/**
 * The friends who come along with the hero of this device, one behind the
 * other, {@link MAX_FRIENDS} at most.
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
  private companions: Query<typeof CompanionComponent> | null = null
  private heroes: Query<typeof PlayerComponent> | null = null

  constructor(private readonly game: CompanionWorld) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.companions = world.queryManager.createQuery([CompanionComponent])
    this.heroes = world.queryManager.createQuery([PlayerComponent])
    const { events } = this.game
    this.subscriptions.add(
      events.on(EngineEvent.PLAYER_ARRIVED, ({ playerId, ...tile }) => {
        if (playerId === this.game.localPlayerId) this.arrive(scene, tile)
      }),
      events.on(EngineEvent.PLAYER_TILE_CHANGED, ({ playerId, tileX, tileY, previous }) => {
        if (previous && playerId === this.game.localPlayerId)
          this.follow({ previous: { ...previous }, now: { tileX, tileY } })
      }),
      events.on(EngineEvent.NPC_TILE_CHANGED, ({ entityId }) => this.followScene(entityId)),
      events.on(EngineEvent.FRIEND_JOIN_REQUESTED, ({ entityId, playerId, helps }) => {
        const entity = world.entityManager.getById(entityId)
        if (entity instanceof Actor && playerId === this.game.localPlayerId) this.join(scene, entity, helps === true)
      }),
      events.on(EngineEvent.FRIEND_LEAVE_REQUESTED, ({ playerId, ...who }) => {
        if (playerId === this.game.localPlayerId) this.leave(scene, who)
      }),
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
    this.companions = null
    this.heroes = null
  }

  public onUpdate(elapsedMs: number): void {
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

  private line(): Actor[] {
    return friendLine(this.companions?.entities ?? [])
  }

  private arrive(scene: Scene, tile: TileCoord): void {
    const store = SessionState.get(scene, GameSaveStateComponent)
    const known = friendsOfPlayer(
      store?.record,
      this.game.localPlayerId,
      (mapId, placementId) => this.find(mapId, placementId),
      this.game.entityLibrary,
    )
    if (this.line().length > 0) return
    const facing = this.hero()?.get(PlayerActorComponent)?.facing
    const beside = this.roomBeside(scene, tile, facing)
    known.slice(0, MAX_FRIENDS).forEach((one, place) => {
      const friend = this.build(scene, one, beside[place] ?? tile)
      const state = friend.get(CompanionComponent)
      if (state) state.place = place
      if (facing) turnFigure(friend, this.game.mapResource, facing)
      scene.add(friend)
      this.game.events.emit(EngineEvent.NPC_TILE_CHANGED, { entityId: friend.id })
    })
  }

  /**
   * Where friends can stand around a hero who has just arrived: behind them
   * first, then at their sides, and not in their way. One step off, so the way
   * of the line begins on the tile of the hero as ever.
   */
  private roomBeside(scene: Scene, { tileX, tileY }: TileCoord, facing: Facing = 'down'): TileCoord[] {
    const { mapResource } = this.game
    const things = scene.world.entities.filter(
      (entity) => entity.has(TriggerComponent) || entity.has(CollisionComponent),
    )
    const isTaken = (tile: TileCoord) =>
      things.some((thing) => isSameTile(thing.get(TileTransformComponent) ?? undefined, tile)) ||
      heroesIn(scene).some((hero) => isStandingOn(hero, tile))
    return BESIDE[facing]
      .map((side) => adjacentTile(tileX, tileY, side))
      .filter((at) => isTileOpen(mapResource, at.tileX, at.tileY) && !isTaken(at))
      .filter((at) => !isWaterToSwim(mapResource, at.tileX, at.tileY))
  }

  private build(scene: Scene, { home, placement, definition }: KnownFriend, { tileX, tileY }: TileCoord): Actor {
    const { mapResource, componentRegistry, localPlayerId } = this.game
    const store = SessionState.get(scene, GameSaveStateComponent)
    // No layer: the ids of its own map mean nothing here, and a hidden one must not hide it.
    const here = { ...placement, layerId: '', tileX, tileY }
    const friend = buildPlacementEntity(here, definition, mapResource, new Map(), componentRegistry, {
      runtime: true,
      world: store?.world,
      held: heldViewOf(store),
    }) as Actor
    this.take(friend, home, nameText(definition, textLanguages(this.game)))
    const state = friend.get(CompanionComponent)
    if (state) {
      state.footOffsetY = state.fullFootOffsetY
      friend.pos.y -= state.footOffsetY
    }
    // The visit goes on after a load, and this body is new.
    const isSpent = store?.players[localPlayerId]?.wentOff.includes(home.placementId)
    if (isSpent && friend.get(TriggerComponent)?.once) friend.addComponent(new TriggerFiredComponent())
    return friend
  }

  private join(scene: Scene, entity: Actor, helps: boolean): void {
    const known = entity.get(CompanionComponent)
    const lives = known?.home ?? this.homeOf(entity)
    const at = entity.get(TileTransformComponent)
    if (!lives || !at || entity.has(PlayerComponent)) return
    const { helps: helped = false, ...where } = lives
    if (known?.following && helped === helps) return
    const home: FriendRecord = helps ? { ...where, helps } : where
    if (known) known.home = home
    if (known?.following) {
      this.remember(scene, (friends) => friends.map((friend) => (isSameFriend(friend, home) ? home : friend)))
      return
    }
    const line = this.line()
    if (isLineFullFor(entity, line)) return
    if (known) {
      known.following = true
      known.trail = []
      known.waits = false
    } else {
      rememberHome(entity)
      // A round it walks is over. Between two tiles it still gets to the one it has taken, by the steps of this system.
      entity.removeComponent(NpcWalkComponent, true)
      this.take(entity, home, this.nameOf(home))
      const state = entity.get(CompanionComponent)
      if (state) state.walking = !this.isOnMiddle(entity, state, at)
    }
    const state = entity.get(CompanionComponent)
    if (state) state.place = line.length
    if (!entity.has(MoveRouteComponent)) entity.vel.setTo(0, 0)
    this.remember(scene, (friends) => this.withNew(friends, home))
    // Its tile is free from here on.
    this.game.events.emit(EngineEvent.NPC_TILE_CHANGED, { entityId: entity.id })
  }

  private leave(scene: Scene, { entityId, person }: Goodbye): void {
    const isMeant = (friend: Entity, home: FriendRecord) =>
      entityId === undefined ? person === undefined || home.entityId === person : friend.id === entityId
    const gone: FriendRecord[] = []
    const staying: CompanionComponent[] = []
    for (const friend of this.line()) {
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
    this.remember(scene, (friends) =>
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
    if (all.length <= MAX_FRIENDS) return all
    const here = this.line().flatMap((friend) => friend.get(CompanionComponent)?.home ?? [])
    return all.filter((known) => here.some((one) => isSameFriend(one, known)))
  }

  private take(entity: Actor, home: FriendRecord, name: LocalizedText): void {
    const at = entity.get(TileTransformComponent)
    const feet = footOffsetOf(entity)
    entity.addComponent(
      new CompanionComponent({ ...home }, name, Math.max(0, footOffsetY(feet * 2)), {
        tileX: at?.tileX ?? 0,
        tileY: at?.tileY ?? 0,
      }),
    )
    // Among everybody who walks, whatever layer it was placed on.
    applyActorDepth(entity, 'hero', depthMap(this.game.mapResource), 0, feet)
  }

  private remember(scene: Scene, change: (friends: readonly FriendRecord[]) => readonly FriendRecord[]): void {
    const store = SessionState.get(scene, GameSaveStateComponent)
    if (!store) return
    store.playerRecord(this.game.localPlayerId)
    const changed = store.commit(({ players }) => {
      const mine = players[this.game.localPlayerId]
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

  private follow(step: HeroStep): void {
    const states: CompanionComponent[] = []
    const on: TileCoord[] = []
    for (const friend of this.line()) {
      const state = friend.get(CompanionComponent)
      const at = friend.get(TileTransformComponent)
      if (!state || !at) continue
      states.push(state)
      on.push(at)
    }
    followHero(states, on, step)
  }

  /** A scene led a friend one tile on: that is the way back. */
  private followScene(entityId: number): void {
    const friend = this.line().find(({ id }) => id === entityId)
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
    const next = trail[0]?.isBack || trail.length > state.place ? trail.shift() : undefined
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
    this.game.events.emit(EngineEvent.NPC_TILE_CHANGED, { entityId: friend.id })
  }

  /** Go on toward the tile it is on its way to, and over it to the next when the frame is long enough. */
  private walk(friend: Actor, state: CompanionComponent, at: TileTransformComponent, elapsedMs: number): void {
    const { width, height } = this.tileSize()
    let left = elapsedMs / 1000
    while (state.walking && left > 0) {
      const behind = Math.max(0, state.trail.length - state.place)
      const speed = this.heroSpeed() * (1 + Math.min(behind, HURRY_TILES) * HURRY_PER_TILE)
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

  private hero(): Entity | undefined {
    return this.heroes?.entities.find((entity) => isHeroOf(entity, this.game.localPlayerId))
  }

  private heroSpeed(): number {
    const hero = this.hero()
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

/** Whether that is the tile `hero` is known to be on. */
function isStandingOn(hero: Actor, { tileX, tileY }: TileCoord): boolean {
  const pc = hero.get(PlayerActorComponent)
  return pc?.lastTileX === tileX && pc.lastTileY === tileY
}
