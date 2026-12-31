import { sayMoved } from '../services/body-name.ts'
import { type Actor, type EventEmitter, type Query, type Scene, System, SystemType, type World } from 'excalibur'
// combat-boundary-ok: 2026-12-06, removed when walkers are claimed by a neutral marker
import { HostileComponent } from '../components/hostile.component.ts'
import { hasBlockingRun } from '../services/blocking-run.ts'
import { isHeroOf } from '../services/heroes.ts'
import { ActionRunComponent } from '../components/action-run.component.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import { HomeTileComponent } from '../components/home-tile.component.ts'
import { LookingUpComponent } from '../components/looking-up.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import { NpcRouteComponent } from '../components/npc-route.component.ts'
import { NpcWalkComponent } from '../components/npc-walk.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { actorFootOffset, actorTile, type TileCoord } from '../services/actor-tile.ts'
import { moveAside } from '../services/carrying.ts'
import { standFigure, turnFigure, walkFigure } from '../services/figure-picture.ts'
import { rememberHome } from '../services/home-tile.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { isTileOpen, isWaterToSwim, keepsAshore } from '../services/tile-entry.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { DIR_DX, DIR_DY, directionToward, FACING_OF, hashString, mixStep, stepToward } from '../utils/npc-walk.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

type WalkerQuery = Query<typeof NpcRouteComponent | typeof MovementComponent>
type PlayerQuery = Query<typeof PlayerComponent>
type MovedQuery = Query<typeof HomeTileComponent>

/**
 * A person this many tiles (Chebyshev) from every player stands still, unless
 * the view shows them. A desktop window at rest shows about 17 × 11 tiles, so
 * 20 has a person arriving from outside the view already underway, and keeps
 * the work to the few people near a player on a large map.
 */
export const NPC_ACTIVE_TILES = 20
/** How far outside the view a person walks too, so one coming in is underway. */
export const NPC_VIEW_MARGIN_TILES = 2
/** A `follow` person only trails a player this close; beyond it, it waits. */
const NPC_FOLLOW_TILES = 12
/** A `wander` person never strays further than this from where it was placed. */
const WANDER_LEASH_TILES = 3
const WANDER_PAUSE_MIN_MS = 400
const WANDER_PAUSE_SPAN_MS = 1200
/** How long a person that is out of range, boxed in or at its goal waits before looking again. */
const IDLE_RECHECK_MS = 500
const BLOCKED_RETRY_MS = 400
/** How long somebody still stands there when a talk is over, so they do not turn away in mid-goodbye. */
const AFTER_TALK_MS = 600
/** Blocked decisions in a row after which a `route` person gives up on its waypoint. */
const BLOCKED_SKIPS_WAYPOINT = 4

/**
 * Moves people while a run is on: `npc-route.behavior` says how.
 *
 * - `still` — never moves (the default, so older data is unchanged).
 * - `wander` — one tile at a time in a direction drawn from the placement
 *   id's seed and a step counter, kept within a few tiles of home.
 * - `route` — walks its waypoints in a loop.
 * - `follow` — trails the nearest player, stopping beside them.
 *
 * Decisions happen only when a person lands on a tile (or its wait runs
 * out): every other frame is one compare against the tile it is walking
 * to, and the movement itself is the `vel` `MotionSystem` already
 * integrates. Nothing is allocated per frame.
 *
 * The host runs this, like every other system: the walk is a pure function
 * of the placement id, the step counter, the map and where the players
 * stand, so a peer replaying the same inputs agrees, and nothing new rides
 * the wire (`docs/concepts/collaboration-and-multiplayer.md`).
 *
 * Whoever's own list is running, because somebody spoke to them, finishes the
 * step they are in, turns to that player and stands until the list is over,
 * however it ends. Whoever a move route led somewhere stands there until no
 * list holds the game up any more: they may still be talking. Everybody else
 * goes on walking. Whoever looks at a hero who came near ({@link LookingUpComponent})
 * stands a moment for it, once, and goes on.
 *
 * A person never enters a wall (any plane), a tile another solid thing
 * holds, or the one a player is on. What can be carried away goes aside for
 * somebody on a round who finds no way past it. One that chooses its own way (`wander`,
 * `follow`) stays out of water too (`keepsAshore`). A hostile is left to `HostileAiSystem`,
 * and anyone carrying a {@link MoveRouteComponent} to `MoveRouteSystem`;
 * when that route is over the person carries on from the tile it stands on.
 * A friend who came along ({@link CompanionComponent}) is `CompanionSystem`'s.
 * When a run ends, everything a system moved (`HomeTileComponent`) goes back
 * to where it was placed.
 *
 * Stateless: the cursor, step counter and wait live on each person's
 * {@link NpcWalkComponent}.
 */
export class NpcMovementSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private scene: Scene | null = null
  private walkers: WalkerQuery | null = null
  private players: PlayerQuery | null = null
  private moved: MovedQuery | null = null
  private runs: Query<typeof ActionRunComponent> | null = null
  private readonly subscriptions = new SubscriptionScope()
  private readonly feet: TileCoord = { tileX: 0, tileY: 0 }
  /** Scratch: set by {@link nearestPlayer}, read straight after. */
  private nearX = 0
  private nearY = 0
  private nearDist = Number.POSITIVE_INFINITY
  /** Scratch: the tiles the view shows, with the margin; written once a tick. */
  private readonly seen = { left: 0, top: 0, right: -1, bottom: -1 }
  /** Scratch: whether the person that decides right now has to stay out of water. */
  private ashore = false
  /** Scratch: the tile that person stands on. */
  private from: TileCoord | undefined

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.walkers = world.queryManager.createQuery([NpcRouteComponent, MovementComponent])
    this.players = world.queryManager.createQuery([PlayerComponent])
    this.moved = world.queryManager.createQuery([HomeTileComponent])
    this.runs = world.queryManager.createQuery([ActionRunComponent])
    this.subscriptions.add(
      // Heard rather than polled: a restart leaves and re-enters the run within
      // one tick, and has to begin with everyone in their place too.
      SessionState.subscribe(scene, RuntimeModeComponent, (mode) => {
        if (!mode) this.sendHome()
      }),
      this.events.on(EngineEvent.MOVE_ROUTE_FINISHED, ({ entityId }) => {
        const entity = world.entityManager.getById(entityId)
        if (entity) this.resume(entity as Actor)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.moved = null
    this.walkers = null
    this.runs = null
    this.players = null
    this.scene = null
  }

  public onUpdate(elapsedMs: number): void {
    const scene = this.scene
    const walkers = this.walkers
    if (!scene || !walkers) return
    if (!isRuntimeModeActive(scene)) return
    this.lookAround(scene)

    for (const entity of walkers.entities) {
      const route = entity.get(NpcRouteComponent)
      if (!route || route.behavior === 'still' || entity.has(HostileComponent)) continue
      if (entity.has(MoveRouteComponent) || entity.has(CompanionComponent)) continue
      const at = entity.get(TileTransformComponent)
      const actor = entity as Actor
      if (!at || !actor.pos || !actor.vel) continue
      const walk = entity.get(NpcWalkComponent) ?? this.attach(actor, at)
      if (!walk) continue

      if (walk.moving) {
        if (!arrived(actor, walk)) continue
        this.land(actor, walk)
      } else if (!walk.held) {
        walk.waitMs -= elapsedMs
      }
      if (this.holdForTalk(actor, walk, at) || this.holdForScene(walk) || holdForLook(actor, elapsedMs)) continue
      if (walk.waitMs > 0) continue
      this.decide(actor, route, walk, at)
    }
  }

  /** Give a person its live block the first time a run sees it. `null` when it cannot walk. */
  private attach(actor: Actor, at: TileTransformComponent): NpcWalkComponent | null {
    const tilesPerSec = actor.get(MovementComponent)?.tilesPerSec ?? 0
    if (tilesPerSec <= 0) return null
    rememberHome(actor)
    const tw = this.tileWidth()
    const seed = hashString(actor.get(PlacementIdComponent)?.id ?? actor.name)
    const walk = new NpcWalkComponent(at.tileX, at.tileY, seed, tilesPerSec * tw)
    actor.addComponent(walk)
    return walk
  }

  private land(actor: Actor, walk: NpcWalkComponent): void {
    actor.pos.x = walk.targetX
    actor.pos.y = walk.targetY
    actor.vel.x = 0
    actor.vel.y = 0
    walk.moving = false
    walk.waitMs = walk.pauseMs
    walk.pauseMs = 0
    // Without a rest the next step may follow at once, and the feet go on.
    if (walk.waitMs > 0) standFigure(actor)
  }

  /** Whether this person stands for the list that runs on them. They turn once: after that the list may turn them itself. */
  private holdForTalk(actor: Actor, walk: NpcWalkComponent, at: TileTransformComponent): boolean {
    const run = actor.get(ActionRunComponent)
    if (!run) {
      if (walk.held) walk.waitMs = Math.max(walk.waitMs, AFTER_TALK_MS)
      walk.held = false
      return false
    }
    if (walk.held) return true
    walk.held = true
    standFigure(actor)
    // A list that starts by itself was started by nobody there is to look at.
    if (run.by === 'auto') return true
    const speaker = this.tileOfPlayer(run.playerId)
    const dir = speaker ? directionToward(speaker.tileX - at.tileX, speaker.tileY - at.tileY, false) : -1
    if (dir >= 0) turnFigure(actor, this.mapResource, FACING_OF[dir])
    return true
  }

  /** Whether the scene that led this person here still goes on. */
  private holdForScene(walk: NpcWalkComponent): boolean {
    if (!walk.staged) return false
    if (hasBlockingRun(this.runs?.entities ?? [])) return true
    walk.staged = false
    walk.waitMs = Math.max(walk.waitMs, AFTER_TALK_MS)
    return false
  }

  /** A move route is over: go on from where it ended. */
  private resume(actor: Actor): void {
    const route = actor.get(NpcRouteComponent)
    const at = actor.get(TileTransformComponent)
    if (!route || !at) return
    const walk = actor.get(NpcWalkComponent) ?? this.attach(actor, at)
    if (!walk) return
    walk.moving = false
    walk.waitMs = 0
    walk.pauseMs = 0
    walk.blocked = 0
    walk.staged = true
    // A wanderer the scene led elsewhere lives there now; it would never move
    // again if it had to stay near a tile it is nowhere near.
    walk.leashTileX = at.tileX
    walk.leashTileY = at.tileY
  }

  private tileOfPlayer(playerId: string): TileCoord | null {
    const hero = this.players?.entities.find((entity) => isHeroOf(entity, playerId)) as Actor | undefined
    const pos = hero?.pos
    if (!hero || !pos) return null
    return actorTile(pos.x, pos.y, actorFootOffset(hero), this.tileWidth(), this.tileHeight(), this.feet)
  }

  /** Pick the next step; claim its tile and start walking, or wait and look again. */
  private decide(actor: Actor, route: NpcRouteComponent, walk: NpcWalkComponent, at: TileTransformComponent): void {
    this.nearestPlayer(actor)
    if (this.nearDist > NPC_ACTIVE_TILES && !this.isSeen(at)) {
      walk.waitMs = IDLE_RECHECK_MS
      standFigure(actor)
      return
    }

    this.from = at
    this.ashore = route.behavior !== 'route' && keepsAshore(this.mapResource, actor)
    let dir: number
    switch (route.behavior) {
      case 'wander':
        dir = this.pickWander(walk, at)
        break
      case 'route':
        dir = this.pickRoute(route, walk, at)
        break
      case 'follow':
        dir = this.pickFollow(walk, at)
        break
      default:
        dir = -1
    }

    if (dir < 0) {
      walk.waitMs = walk.waitMs > 0 ? walk.waitMs : BLOCKED_RETRY_MS
      standFigure(actor)
      return
    }
    walk.blocked = 0
    this.claim(actor, walk, at, dir)
  }

  private claim(actor: Actor, walk: NpcWalkComponent, at: TileTransformComponent, dir: number): void {
    const tw = this.tileWidth()
    const th = this.tileHeight()
    at.tileX += DIR_DX[dir]
    at.tileY += DIR_DY[dir]
    walk.dir = dir
    walk.targetX = at.tileX * tw + tw / 2
    walk.targetY = at.tileY * th + th / 2
    walk.moving = true
    actor.vel.x = DIR_DX[dir] * walk.speedPxPerSec
    actor.vel.y = DIR_DY[dir] * walk.speedPxPerSec
    walkFigure(actor, this.mapResource, FACING_OF[dir])
    sayMoved(this.events, actor)
  }

  private pickWander(walk: NpcWalkComponent, at: TileTransformComponent): number {
    const h = mixStep(walk.seed, walk.step++)
    walk.pauseMs = WANDER_PAUSE_MIN_MS + ((h >>> 8) % WANDER_PAUSE_SPAN_MS)
    const base = h & 3
    for (let i = 0; i < 4; i++) {
      const dir = (base + i) & 3
      const x = at.tileX + DIR_DX[dir]
      const y = at.tileY + DIR_DY[dir]
      if (Math.abs(x - walk.leashTileX) > WANDER_LEASH_TILES || Math.abs(y - walk.leashTileY) > WANDER_LEASH_TILES) {
        continue
      }
      if (this.canEnter(x, y)) return dir
    }
    walk.blocked++
    walk.pauseMs = 0
    walk.waitMs = BLOCKED_RETRY_MS
    return -1
  }

  private pickRoute(route: NpcRouteComponent, walk: NpcWalkComponent, at: TileTransformComponent): number {
    const waypoints = route.waypoints
    if (waypoints.length === 0) {
      walk.waitMs = IDLE_RECHECK_MS
      return -1
    }
    let goal = waypoints[walk.waypointIndex % waypoints.length]
    if (goal.tileX === at.tileX && goal.tileY === at.tileY) {
      walk.waypointIndex = (walk.waypointIndex + 1) % waypoints.length
      goal = waypoints[walk.waypointIndex]
      if (goal.tileX === at.tileX && goal.tileY === at.tileY) {
        walk.waitMs = IDLE_RECHECK_MS
        return -1
      }
    }
    const toGoal = () => stepToward(goal.tileX - at.tileX, goal.tileY - at.tileY, at.tileX, at.tileY, this.mayEnter)
    let dir = toGoal()
    if (dir < 0 && this.pushAside(at, goal)) dir = toGoal()
    if (dir >= 0) return dir
    // Boxed in on the way: wait, and after a few tries give this waypoint up.
    if (++walk.blocked >= BLOCKED_SKIPS_WAYPOINT) {
      walk.blocked = 0
      walk.waypointIndex = (walk.waypointIndex + 1) % waypoints.length
    }
    walk.waitMs = BLOCKED_RETRY_MS
    return -1
  }

  /** What can be carried goes aside for a person on their round, off all of the straight way to `goal`. */
  private pushAside(at: TileCoord, goal: TileCoord): boolean {
    const [dx, dy] = [goal.tileX - at.tileX, goal.tileY - at.tileY]
    const dir = directionToward(dx, dy, false)
    if (!this.scene || dir < 0) return false
    const way = Array.from({ length: Math.max(Math.abs(dx), Math.abs(dy)) }, (_, i) => ({
      tileX: at.tileX + DIR_DX[dir] * (i + 1),
      tileY: at.tileY + DIR_DY[dir] * (i + 1),
    }))
    return moveAside(this.scene, this.mapResource, way[0], way)
  }

  private pickFollow(walk: NpcWalkComponent, at: TileTransformComponent): number {
    const dx = this.nearX - at.tileX
    const dy = this.nearY - at.tileY
    if (Math.abs(dx) + Math.abs(dy) <= 1 || this.nearDist > NPC_FOLLOW_TILES) {
      walk.waitMs = IDLE_RECHECK_MS / 2
      return -1
    }
    const dir = stepToward(dx, dy, at.tileX, at.tileY, this.mayEnter)
    if (dir < 0) walk.waitMs = BLOCKED_RETRY_MS
    return dir
  }

  private readonly mayEnter = (x: number, y: number): boolean => this.canEnter(x, y)

  /** Inside the map, no wall on any plane, and no player on or against the tile. */
  private canEnter(x: number, y: number): boolean {
    if (!isTileOpen(this.mapResource, x, y, false, this.from)) return false
    if (this.ashore && isWaterToSwim(this.mapResource, x, y)) return false
    const players = this.players
    if (!players) return true
    const tw = this.tileWidth()
    const th = this.tileHeight()
    const cx = x * tw + tw / 2
    const cy = y * th + th / 2
    for (const player of players.entities) {
      const pos = (player as Actor).pos
      if (pos && Math.abs(pos.x - cx) < tw && Math.abs(pos.y + actorFootOffset(player) - cy) < th) return false
    }
    return true
  }

  /**
   * A step out, a tall screen or a camera held at the edge of the map shows
   * more than {@link NPC_ACTIVE_TILES} to one side of the hero.
   */
  private lookAround(scene: Scene): void {
    const { engine, camera } = scene
    const tw = this.tileWidth()
    const th = this.tileHeight()
    const halfWidth = (engine?.drawWidth ?? 0) / 2
    const halfHeight = (engine?.drawHeight ?? 0) / 2
    if (!(halfWidth > 0) || !(halfHeight > 0)) return
    this.seen.left = Math.floor((camera.pos.x - halfWidth) / tw) - NPC_VIEW_MARGIN_TILES
    this.seen.top = Math.floor((camera.pos.y - halfHeight) / th) - NPC_VIEW_MARGIN_TILES
    this.seen.right = Math.floor((camera.pos.x + halfWidth) / tw) + NPC_VIEW_MARGIN_TILES
    this.seen.bottom = Math.floor((camera.pos.y + halfHeight) / th) + NPC_VIEW_MARGIN_TILES
  }

  private isSeen({ tileX, tileY }: TileTransformComponent): boolean {
    const { left, top, right, bottom } = this.seen
    return tileX >= left && tileX <= right && tileY >= top && tileY <= bottom
  }

  /** Tile and distance of the player nearest to `actor`, into the scratch fields. */
  private nearestPlayer(actor: Actor): void {
    const tw = this.tileWidth()
    const th = this.tileHeight()
    const ax = Math.floor(actor.pos.x / tw)
    const ay = Math.floor(actor.pos.y / th)
    this.nearDist = Number.POSITIVE_INFINITY
    const players = this.players
    if (!players) return
    for (const player of players.entities) {
      const pos = (player as Actor).pos
      if (!pos) continue
      const feet = actorTile(pos.x, pos.y, actorFootOffset(player), tw, th, this.feet)
      const px = feet.tileX
      const py = feet.tileY
      const dist = Math.max(Math.abs(px - ax), Math.abs(py - ay))
      if (dist < this.nearDist) {
        this.nearDist = dist
        this.nearX = px
        this.nearY = py
      }
    }
  }

  /** The run is over: everything that was moved goes back to the tile it was placed on. */
  private sendHome(): void {
    const tw = this.tileWidth()
    const th = this.tileHeight()
    for (const entity of this.moved?.entities ?? []) {
      const home = entity.get(HomeTileComponent)
      const at = entity.get(TileTransformComponent)
      if (!home || !at) continue
      const actor = entity as Actor
      actor.pos.x = home.tileX * tw + tw / 2
      actor.pos.y = home.tileY * th + th / 2
      actor.vel.x = 0
      actor.vel.y = 0
      at.tileX = home.tileX
      at.tileY = home.tileY
      // At once, not at the end of the frame: a restart is already running by then.
      entity.removeComponent(HomeTileComponent, true)
      entity.removeComponent(NpcWalkComponent, true)
      sayMoved(this.events, actor)
    }
  }

  private tileWidth(): number {
    return this.mapResource.mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
  }

  private tileHeight(): number {
    return this.mapResource.mapData?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
  }
}

/** Whether this person stands a moment for a hero who came near. `LookUpSystem` turns them. */
function holdForLook(actor: Actor, elapsedMs: number): boolean {
  const look = actor.get(LookingUpComponent)
  if (!look || look.holdMs <= 0) return false
  look.holdMs -= elapsedMs
  return true
}

/** Whether the person has reached (or passed) the centre of the tile it is walking to. */
function arrived(actor: Actor, walk: NpcWalkComponent): boolean {
  switch (walk.dir) {
    case 0:
      return actor.pos.y <= walk.targetY
    case 1:
      return actor.pos.x >= walk.targetX
    case 2:
      return actor.pos.y >= walk.targetY
    default:
      return actor.pos.x <= walk.targetX
  }
}
