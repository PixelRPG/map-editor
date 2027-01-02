import { sayMoved } from '../services/body-name.ts'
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
import { hasHeroInRun, heroesIn, heroOf, sitsOut, standingHeroes, tileStoodOn } from '../services/heroes.ts'
import { whoLeadsOn } from '../services/sitting-out.ts'
import { CollisionComponent } from '../components/collision.component.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import { NpcWalkComponent } from '../components/npc-walk.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { PlayerSessionComponent } from '../components/player-session.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { TriggerComponent } from '../components/trigger.component.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { type FriendRecord, friendsOf, isSameFriend } from '../format/save-record.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { TileCoord } from '../services/actor-tile.ts'
import { buildFriend, comeAlong } from '../services/build-friend.ts'
import { standFigure, turnFigure } from '../services/figure-picture.ts'
import { type FindPlacement, friendsOfPlayer } from '../services/friend-home.ts'
import { friendLine, isLineFullFor, isSameTile, MAX_FRIENDS } from '../services/friend-line.ts'
import { FriendWalk } from '../services/friend-walk.ts'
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
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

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
  private walk: FriendWalk | null = null

  constructor(private readonly game: CompanionWorld) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.companions = world.queryManager.createQuery([CompanionComponent])
    const { events } = this.game
    this.walk = new FriendWalk(scene, this.game, (playerId) => this.line(playerId))
    this.subscriptions.add(
      events.on(EngineEvent.PLAYER_ARRIVED, ({ playerId }) => this.arrive(scene, playerId)),
      events.on(EngineEvent.PLAYER_TILE_CHANGED, ({ playerId, tileX, tileY, previous }) => {
        if (!previous) return
        for (const id of [playerId, ...whoGoesAlong(scene, playerId)]) {
          this.walk?.follow(id, { previous: { ...previous }, now: { tileX, tileY } })
        }
      }),
      events.on(EngineEvent.NPC_TILE_CHANGED, ({ who }) => this.walk?.followScene(who)),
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
    // Where it begins in a run that goes on, whoever came along before is beside their hero again.
    const isGoingOn = SessionState.get(scene, PlayerSessionComponent)?.wasInRuntime
    if (isGoingOn) for (const hero of heroesIn(scene)) this.arrive(scene, whose(hero))
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.scene = null
    this.companions = null
    this.walk = null
  }

  public onUpdate(elapsedMs: number): void {
    this.takeOver()
    for (const friend of this.line()) this.walk?.move(friend, elapsedMs)
  }

  private line(playerId?: string): Actor[] {
    return friendLine(this.companions?.entities ?? [], playerId)
  }

  /** Build those who come along with `playerId`, around their hero. */
  private arrive(scene: Scene, playerId: string): void {
    this.takeOver()
    const hero = heroOf(scene, playerId)
    const tile = tileStoodOn(hero)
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
    const scene = this.scene
    const { localPlayerId } = this.game
    const first = scene && heroOf(scene, localPlayerId)
    const tile = tileStoodOn(first)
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
    this.walk?.stepTo(friend, state, at, tile, false)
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
      if (state) state.walking = !this.walk?.isOnMiddle(entity, state, at)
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
      if (state.walking && !friend.has(MoveRouteComponent)) this.walk?.putOn(friend, state)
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
}

/** The players who sit out and go along with the hero of `playerId` meanwhile. */
function whoGoesAlong(scene: Scene, playerId: string): string[] {
  const resting = heroesIn(scene).filter(sitsOut)
  if (resting.length === 0) return []
  const first = whoLeadsOn(scene)
  return first && whose(first) === playerId ? resting.map(whose) : []
}

/** Whether that is the tile `hero` is known to be on. */
function isStandingOn(hero: Actor, { tileX, tileY }: TileCoord): boolean {
  const pc = hero.get(PlayerActorComponent)
  return pc?.lastTileX === tileX && pc.lastTileY === tileY
}
