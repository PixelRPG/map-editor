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
import type { FriendRecord } from '../format/save-record.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { applyActorDepth } from '../services/actor-depth.ts'
import { footOffsetY, type TileCoord } from '../services/actor-tile.ts'
import { depthSpan } from '../services/depth-sort.ts'
import { standFigure, turnFigure, walkFigure } from '../services/figure-picture.ts'
import { type FindPlacement, friendOfPlayer, type KnownFriend } from '../services/friend-home.ts'
import { rememberHome } from '../services/home-tile.ts'
import { isHeroOf } from '../services/save-snapshot.ts'
import {
  type EntityDefinition,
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

/**
 * One friend who comes along with the hero of this device.
 *
 * It steps onto the tile the hero has just left, so it needs no way finder and
 * meets no wall. It blocks nobody (`SolidThingSystem`), so a hero who turns
 * back changes places with it.
 *
 * **Whatever moves the hero**, the friend follows the tiles they were on: their
 * own steps, a scene, a push. Where nobody stepped (a run begins, a door, a
 * loaded save: `PLAYER_ARRIVED`) it is put on the hero's tile, behind them, and
 * comes into view with the first step.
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
      events.on(EngineEvent.PLAYER_ARRIVED, (tile) => this.arrive(scene, tile)),
      events.on(EngineEvent.PLAYER_TILE_CHANGED, ({ previous }) => {
        const friend = this.friend()?.get(CompanionComponent)
        if (!friend || !previous) return
        friend.trail.push({ tileX: previous.tileX, tileY: previous.tileY })
        friend.waits = false
      }),
      events.on(EngineEvent.NPC_TILE_CHANGED, ({ entityId }) => this.followScene(entityId)),
      events.on(EngineEvent.FRIEND_JOIN_REQUESTED, ({ entityId, playerId }) => {
        const entity = world.entityManager.getById(entityId)
        if (entity instanceof Actor && playerId === this.game.localPlayerId) this.join(scene, entity)
      }),
      events.on(EngineEvent.FRIEND_LEAVE_REQUESTED, ({ playerId }) => {
        if (playerId === this.game.localPlayerId) this.leave(scene)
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
    const friend = this.friend()
    if (!friend) return
    const state = friend.get(CompanionComponent)
    const at = friend.get(TileTransformComponent)
    if (!state || !at || friend.has(MoveRouteComponent)) return
    if (!state.walking && (state.waits || !this.takeNextTile(friend, state, at))) {
      state.idleMs += elapsedMs
      if (state.idleMs >= STAND_AFTER_MS) standFigure(friend)
      return
    }
    state.idleMs = 0
    this.walk(friend, state, at, elapsedMs)
  }

  // ───────────────────────────────────────────────── coming and going

  private friend(): Actor | null {
    for (const entity of this.companions?.entities ?? []) {
      if (entity.isActive && entity.get(CompanionComponent)?.following) return entity as Actor
    }
    return null
  }

  private arrive(scene: Scene, tile: TileCoord): void {
    const store = SessionState.get(scene, GameSaveStateComponent)
    const known = friendOfPlayer(
      store?.record,
      this.game.localPlayerId,
      (mapId, placementId) => this.find(mapId, placementId),
      this.game.entityLibrary,
    )
    if (!known || this.friend()) return
    const friend = this.build(scene, known, tile)
    const facing = this.hero()?.get(PlayerActorComponent)?.facing
    if (facing) turnFigure(friend, this.game.mapResource, facing)
    scene.add(friend)
    this.game.events.emit(EngineEvent.NPC_TILE_CHANGED, { entityId: friend.id })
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

  private join(scene: Scene, entity: Actor): void {
    const known = entity.get(CompanionComponent)
    if (known?.following) return
    const home = known?.home ?? this.homeOf(entity)
    const at = entity.get(TileTransformComponent)
    if (!home || !at || entity.has(PlayerComponent)) return
    this.leave(scene)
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
    if (!entity.has(MoveRouteComponent)) entity.vel.setTo(0, 0)
    this.remember(scene, home)
    // Its tile is free from here on.
    this.game.events.emit(EngineEvent.NPC_TILE_CHANGED, { entityId: entity.id })
  }

  private leave(scene: Scene): void {
    const friend = this.friend()
    const state = friend?.get(CompanionComponent)
    if (state) {
      state.following = false
      // Between two tiles it would stop with a foot in the air: it stands on the one it was going to.
      if (friend && state.walking && !friend.has(MoveRouteComponent)) this.putOn(friend, state)
      state.trail = []
      if (friend) standFigure(friend)
    }
    this.remember(scene, null)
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
    applyActorDepth(entity, 'hero', depthSpan(this.game.mapResource.mapData), 0, feet)
  }

  private remember(scene: Scene, friend: FriendRecord | null): void {
    const store = SessionState.get(scene, GameSaveStateComponent)
    if (!store) return
    store.playerRecord(this.game.localPlayerId)
    const changed = store.commit(({ players }) => {
      const mine = players[this.game.localPlayerId]
      if (friend) mine.friend = { ...friend }
      else delete mine.friend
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
    if (map?.id === mapId) return map.objectPlacements?.find(({ id }) => id === placementId)
    return this.game.findPlacement?.(mapId, placementId)
  }

  // ─────────────────────────────────────────────────────────── walking

  /** A scene led the friend one tile on: that is the way back. */
  private followScene(entityId: number): void {
    const friend = this.friend()
    const state = friend?.get(CompanionComponent)
    const at = friend?.get(TileTransformComponent)
    if (!friend || !state || !at || friend.id !== entityId) return
    if (at.tileX === state.lastTileX && at.tileY === state.lastTileY) return
    if (friend.has(MoveRouteComponent)) {
      state.trail.unshift({ tileX: state.lastTileX, tileY: state.lastTileY })
      state.walking = false
      state.waits = true
    }
    state.lastTileX = at.tileX
    state.lastTileY = at.tileY
  }

  /** Make the next tile of the trail its own. `false` = there is none. */
  private takeNextTile(friend: Actor, state: CompanionComponent, at: TileTransformComponent): boolean {
    const { trail } = state
    // A way that comes by here again later is cut short: every tile of it was walked, so none is a wall.
    const isNear = ({ tileX, tileY }: TileCoord) => Math.abs(tileX - at.tileX) + Math.abs(tileY - at.tileY) <= 1
    const shortcut = trail.findLastIndex(isNear)
    if (shortcut > 0) trail.splice(0, shortcut)
    let next = trail.shift()
    if (next && next.tileX === at.tileX && next.tileY === at.tileY) next = trail.shift()
    if (!next) return false
    const [dx, dy] = [next.tileX - at.tileX, next.tileY - at.tileY]
    at.tileX = state.lastTileX = next.tileX
    at.tileY = state.lastTileY = next.tileY
    // A hero who was thrown over more than a tile in one frame left no way between.
    if (Math.max(Math.abs(dx), Math.abs(dy)) > 1) this.putOn(friend, state)
    else {
      state.walking = true
      walkFigure(friend, this.game.mapResource, pickFacing(dx, dy, 'down'))
    }
    this.game.events.emit(EngineEvent.NPC_TILE_CHANGED, { entityId: friend.id })
    return true
  }

  /** Go on toward the tile it is on its way to, and over it to the next when the frame is long enough. */
  private walk(friend: Actor, state: CompanionComponent, at: TileTransformComponent, elapsedMs: number): void {
    const { width, height } = this.tileSize()
    let left = elapsedMs / 1000
    while (state.walking && left > 0) {
      const speed = this.heroSpeed() * (1 + Math.min(state.trail.length, HURRY_TILES) * HURRY_PER_TILE)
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
      if (left > 0) this.takeNextTile(friend, state, at)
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
