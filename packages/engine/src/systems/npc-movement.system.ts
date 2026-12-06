import { type Actor, type EventEmitter, type Query, type Scene, System, SystemType, type World } from 'excalibur'
// combat-boundary-ok: 2026-12-06, removed when walkers are claimed by a neutral marker
import { HostileComponent } from '../components/hostile.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import { NpcRouteComponent } from '../components/npc-route.component.ts'
import { NpcWalkComponent } from '../components/npc-walk.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { actorTile, type TileCoord } from '../services/actor-tile.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { LAYER_PLANES } from '../types/data/LayerData.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { DIR_DX, DIR_DY, directionToward, hashString, mixStep } from '../utils/npc-walk.ts'

type WalkerQuery = Query<typeof NpcRouteComponent | typeof MovementComponent>
type PlayerQuery = Query<typeof PlayerComponent>

/**
 * A person this many tiles (Chebyshev) from every player stands still.
 * The smallest view a run opens with is 15 × 10 tiles (`PLAY_MIN_TILES`) and
 * a desktop window shows about 17 × 11, so nothing inside half of that is
 * ever off screen; 20 leaves a margin wide enough that a person arriving
 * from outside the view is already underway, and keeps the work to the few
 * people near a player on a large map.
 */
export const NPC_ACTIVE_TILES = 20
/** A `follow` person only trails a player this close; beyond it, it waits. */
export const NPC_FOLLOW_TILES = 12
/** A `wander` person never strays further than this from where it was placed. */
const WANDER_LEASH_TILES = 3
const WANDER_PAUSE_MIN_MS = 400
const WANDER_PAUSE_SPAN_MS = 1200
/** How long a person that is out of range, boxed in or at its goal waits before looking again. */
const IDLE_RECHECK_MS = 500
const BLOCKED_RETRY_MS = 400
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
 * A person never enters a wall (any plane), a tile another solid thing
 * holds, or the one a player is on. A hostile is left to `HostileAiSystem`.
 * When a run stops every person goes back to where it was placed.
 *
 * Stateless: the cursor, step counter and wait live on each person's
 * {@link NpcWalkComponent}.
 */
export class NpcMovementSystem extends System {
  public readonly systemType = SystemType.Update

  private scene: Scene | null = null
  private walkers: WalkerQuery | null = null
  private players: PlayerQuery | null = null
  private readonly feet: TileCoord = { tileX: 0, tileY: 0 }
  /** Scratch: set by {@link nearestPlayer}, read straight after. */
  private nearX = 0
  private nearY = 0
  private nearDist = Number.POSITIVE_INFINITY
  private wasRun = false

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
  }

  public dispose(): void {
    this.walkers = null
    this.players = null
    this.scene = null
  }

  public onUpdate(elapsedMs: number): void {
    const scene = this.scene
    const walkers = this.walkers
    if (!scene || !walkers) return
    if (!isRuntimeModeActive(scene)) {
      if (this.wasRun) {
        this.wasRun = false
        this.sendHome(walkers)
      }
      return
    }
    this.wasRun = true

    for (const entity of walkers.entities) {
      const route = entity.get(NpcRouteComponent)
      if (!route || route.behavior === 'still' || entity.has(HostileComponent)) continue
      const at = entity.get(TileTransformComponent)
      const actor = entity as Actor
      if (!at || !actor.pos || !actor.vel) continue
      const walk = entity.get(NpcWalkComponent) ?? this.attach(actor, at)
      if (!walk) continue

      if (walk.moving) {
        if (!arrived(actor, walk)) continue
        this.land(actor, walk)
      } else {
        walk.waitMs -= elapsedMs
      }
      if (walk.waitMs > 0) continue
      this.decide(actor, route, walk, at)
    }
  }

  /** Give a person its live block the first time a run sees it. `null` when it cannot walk. */
  private attach(actor: Actor, at: TileTransformComponent): NpcWalkComponent | null {
    const tilesPerSec = actor.get(MovementComponent)?.tilesPerSec ?? 0
    if (tilesPerSec <= 0) return null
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
  }

  /** Pick the next step; claim its tile and start walking, or wait and look again. */
  private decide(actor: Actor, route: NpcRouteComponent, walk: NpcWalkComponent, at: TileTransformComponent): void {
    this.nearestPlayer(actor)
    if (this.nearDist > NPC_ACTIVE_TILES) {
      walk.waitMs = IDLE_RECHECK_MS
      return
    }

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
    this.events.emit(EngineEvent.NPC_TILE_CHANGED, { entityId: actor.id })
  }

  private pickWander(walk: NpcWalkComponent, at: TileTransformComponent): number {
    const h = mixStep(walk.seed, walk.step++)
    walk.pauseMs = WANDER_PAUSE_MIN_MS + ((h >>> 8) % WANDER_PAUSE_SPAN_MS)
    const base = h & 3
    for (let i = 0; i < 4; i++) {
      const dir = (base + i) & 3
      const x = at.tileX + DIR_DX[dir]
      const y = at.tileY + DIR_DY[dir]
      if (Math.abs(x - walk.homeTileX) > WANDER_LEASH_TILES || Math.abs(y - walk.homeTileY) > WANDER_LEASH_TILES) {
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
    const dir = this.stepToward(goal.tileX - at.tileX, goal.tileY - at.tileY, at)
    if (dir >= 0) return dir
    // Boxed in on the way: wait, and after a few tries give this waypoint up.
    if (++walk.blocked >= BLOCKED_SKIPS_WAYPOINT) {
      walk.blocked = 0
      walk.waypointIndex = (walk.waypointIndex + 1) % waypoints.length
    }
    walk.waitMs = BLOCKED_RETRY_MS
    return -1
  }

  private pickFollow(walk: NpcWalkComponent, at: TileTransformComponent): number {
    const dx = this.nearX - at.tileX
    const dy = this.nearY - at.tileY
    if (Math.abs(dx) + Math.abs(dy) <= 1 || this.nearDist > NPC_FOLLOW_TILES) {
      walk.waitMs = IDLE_RECHECK_MS / 2
      return -1
    }
    const dir = this.stepToward(dx, dy, at)
    if (dir < 0) walk.waitMs = BLOCKED_RETRY_MS
    return dir
  }

  /** The free direction that closes `(dx, dy)`: the longer axis first, then the shorter. */
  private stepToward(dx: number, dy: number, at: TileTransformComponent): number {
    for (let second = 0; second < 2; second++) {
      const dir = directionToward(dx, dy, second === 1)
      if (dir >= 0 && this.canEnter(at.tileX + DIR_DX[dir], at.tileY + DIR_DY[dir])) return dir
    }
    return -1
  }

  /** Inside the map, no wall on any plane, and no player on or against the tile. */
  private canEnter(x: number, y: number): boolean {
    const mapData = this.mapResource.mapData
    if (!mapData || x < 0 || y < 0 || x >= mapData.columns || y >= mapData.rows) return false
    for (const plane of LAYER_PLANES) {
      const tile = this.mapResource.getTileMapForPlane(plane)?.getTile(x, y)
      if (tile && (tile.isSolid || tile.getColliders().length > 0)) return false
    }
    const players = this.players
    if (!players) return true
    const tw = this.tileWidth()
    const th = this.tileHeight()
    const cx = x * tw + tw / 2
    const cy = y * th + th / 2
    for (const player of players.entities) {
      const pos = (player as Actor).pos
      const foot = player.get(PlayerActorComponent)?.footOffsetY ?? 0
      if (pos && Math.abs(pos.x - cx) < tw && Math.abs(pos.y + foot - cy) < th) return false
    }
    return true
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
      const feet = actorTile(pos.x, pos.y, player.get(PlayerActorComponent)?.footOffsetY ?? 0, tw, th, this.feet)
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

  /** A run just stopped: everyone goes back to the tile they were placed on. */
  private sendHome(walkers: WalkerQuery): void {
    const tw = this.tileWidth()
    const th = this.tileHeight()
    for (const entity of walkers.entities) {
      const walk = entity.get(NpcWalkComponent)
      if (!walk) continue
      const actor = entity as Actor
      actor.pos.x = walk.homeTileX * tw + tw / 2
      actor.pos.y = walk.homeTileY * th + th / 2
      actor.vel.x = 0
      actor.vel.y = 0
      const at = entity.get(TileTransformComponent)
      if (at) {
        at.tileX = walk.homeTileX
        at.tileY = walk.homeTileY
      }
      entity.removeComponent(NpcWalkComponent)
    }
  }

  private tileWidth(): number {
    return this.mapResource.mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
  }

  private tileHeight(): number {
    return this.mapResource.mapData?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
  }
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
