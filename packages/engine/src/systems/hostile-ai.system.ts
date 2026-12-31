import { sayHit, sayMoved } from '../services/body-name.ts'
import { type Actor, type EventEmitter, type Query, type Scene, System, SystemType, type World } from 'excalibur'
import { nearestHero, standingHeroes } from '../services/heroes.ts'
import { HomeTileComponent } from '../components/home-tile.component.ts'
import { CollisionComponent } from '../components/collision.component.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import { HostileComponent } from '../components/hostile.component.ts'
import { HostileRuntimeComponent } from '../components/hostile-runtime.component.ts'
import { HurtboxComponent } from '../components/hurtbox.component.ts'
import { KnockbackComponent } from '../components/knockback.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import { NpcRouteComponent } from '../components/npc-route.component.ts'
import { SeesStarsComponent } from '../components/sees-stars.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { actorFoot, type FootPoint } from '../services/actor-tile.ts'
import { standFigure, walkFigure } from '../services/figure-picture.ts'
import { isPlayerBusy } from '../services/player-busy.ts'
import { rememberHome } from '../services/home-tile.ts'
import { PlacedStepper } from '../services/placed-stepper.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { keepsAshore } from '../services/tile-entry.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { combatSession, heroFight, isInvulnerable } from '../utils/combat.ts'
import { haltGait, trackGait } from '../utils/gait.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

type HostileQuery = Query<typeof HostileComponent>

/** Speed for a hostile whose definition carries no `movement`, in tiles/sec. */
const FALLBACK_TILES_PER_SEC = 2
/** How close, in tiles, counts as touching for contact damage. */
const CONTACT_TILES = 0.75
/**
 * How close a chaser comes, in tiles: near enough to touch, and still in
 * front of the hero, where even one at a corner is within a swing.
 */
const CHASE_STOP_TILES = 0.65
/** How close, in tiles, counts as having arrived at a waypoint. */
const WAYPOINT_ARRIVE_TILES = 0.25
/** How close, in tiles, counts as home. */
const HOME_ARRIVE_TILES = 0.1
/** An enemy that came no closer for this long gives its goal up. */
const GIVE_UP_MS = 2000
/** What counts as closer, in tiles. Every enemy that walks at all does this much in time. */
const CLOSER_TILES = 0.25
/** So long after a talk or a scene nobody hits: the hero can look up and take two steps away from who has come near. */
export const SAFE_AFTER_MS = 1500
/**
 * Speed along a wall per px that is left to go, in 1/s. It slows down over the
 * last few px, so that a late frame cannot make it swing around the spot.
 */
const SLIDE_PER_SEC = 8

/**
 * Drives every hostile: how it moves and what touching it costs.
 *
 * Three behaviours, and the entity's other components supply everything
 * except the aggression itself — `movement` the speed, `npc-route` the
 * patrol path, `visual` the look. A hostile is
 * an ordinary placement with one more component on it, which is why it
 * can be built with the object brush and needs no map data of its own.
 *
 * - `stationary` — never moves; whoever pushes against it is hurt.
 * - `patrol` — walks its `npc-route` waypoints in a loop, ignoring the
 *   player. Falls back to standing still when the route is empty.
 * - `chase` — walks up to the nearest hero once inside `aggroTiles`, and stands
 *   still outside it.
 *
 * Every distance is from feet to feet (`services/actor-tile.ts`).
 *
 * **It walks in a straight line and finds no way around anything.** Walls,
 * solid things and the edge of the map stop it, each axis on its own, so it
 * slides along them (`PlacedStepper`). When it comes no closer for
 * {@link GIVE_UP_MS}, a chaser goes home until the hero moves on, and a patrol
 * goes for its next waypoint.
 *
 * While the player reads, answers or watches a scene they cannot step away: then
 * nobody hurts the hero, and a chaser stays where it is ({@link SAFE_AFTER_MS}).
 *
 * The position is checked where the frame begins, after `MotionSystem` has
 * moved everybody, so a knockback is held by the same walls.
 *
 * Gated on `RuntimeModeComponent` the way `PlayerSystem` is: enemies must
 * be inert while the map is being edited, or placing one would start a
 * fight in the editor.
 *
 * One that sees stars (`ThrownHitSystem`) stands where it is and hurts nobody.
 *
 * **Enemies take turns.** After a touch nobody hurts that hero for the
 * `attackEveryMs` of the one that did: two of them take no more hearts than one.
 *
 * Stateless — the patrol cursor and the last position live on each hostile's
 * {@link HostileRuntimeComponent}, the clock on the session, and how long a hero is safe on their {@link HeroFightComponent}.
 */
export class HostileAiSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private scene: Scene | null = null
  private hostileQuery: HostileQuery | null = null
  private readonly subscriptions = new SubscriptionScope()
  private readonly stepper: PlacedStepper
  /** Scratch, so measuring allocates nothing: the hero in question, and where to. A hostile's position is its foot. */
  private readonly playerFeet: FootPoint = { x: 0, y: 0 }
  private readonly goal: FootPoint = { x: 0, y: 0 }

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
  ) {
    super()
    this.stepper = new PlacedStepper(mapResource, events)
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.hostileQuery = world.queryManager.createQuery([HostileComponent])
    this.subscriptions.add(
      // Where a scene leaves it is where it stands, whatever was in the way.
      this.events.on(EngineEvent.MOVE_ROUTE_FINISHED, ({ entityId }) => {
        const actor = world.entityManager.getById(entityId) as Actor | undefined
        const runtime = actor?.get(HostileRuntimeComponent)
        if (!actor || !runtime) return
        runtime.last.x = actor.pos.x
        runtime.last.y = actor.pos.y
        runtime.ashore = null
        haltGait(runtime.gait)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.scene = null
    this.hostileQuery = null
  }

  public onUpdate(elapsedMs: number): void {
    const scene = this.scene
    if (!scene || !this.hostileQuery) return
    if (!isRuntimeModeActive(scene)) return

    // Asked anew each frame: when the one they hunt has to sit out, they go for the next.
    const heroes = standingHeroes(scene)
    const { nowMs } = combatSession(scene)
    const isBusy = isPlayerBusy(scene)
    if (isBusy) for (const hero of heroes) keepSafe(hero, nowMs, SAFE_AFTER_MS)
    const tileWidth = this.stepper.measure().width

    for (const entity of this.hostileQuery.entities) {
      const hostile = entity.get(HostileComponent)
      const actor = entity as Actor
      if (!hostile || !actor.pos || !actor.vel || entity.has(CompanionComponent)) continue

      const runtime = this.runtimeOf(actor, tileWidth)
      const hunted = nearestHero(heroes, actor.pos)
      if (hunted) actorFoot(hunted, this.playerFeet)
      // A scene is walking it, by its own rules: it still hurts to touch, but it does not steer.
      if (!entity.has(MoveRouteComponent)) {
        const { x, y } = runtime.last
        this.stand(actor, hostile, runtime, heroes)
        this.look(actor, runtime, runtime.last.x - x, runtime.last.y - y, elapsedMs)
        this.steer(actor, hostile, runtime, hunted !== null, isBusy, nowMs)
      }
      if (entity.has(SeesStarsComponent)) continue
      for (const hero of heroes) this.tryContactHit(actor, hostile, runtime, hero, nowMs, tileWidth)
    }
  }

  /**
   * The live AI block, attached with the speed from `movement` when a run
   * first sees the hostile. Its home is gone once a run has ended, and then
   * the block of that run is of no use either.
   */
  private runtimeOf(actor: Actor, tileWidth: number): HostileRuntimeComponent {
    const known = actor.get(HostileRuntimeComponent)
    if (known && (actor.has(HomeTileComponent) || !actor.has(TileTransformComponent))) return known
    if (known) actor.removeComponent(HostileRuntimeComponent, true)
    rememberHome(actor)
    const tilesPerSec = actor.get(MovementComponent)?.tilesPerSec ?? FALLBACK_TILES_PER_SEC
    const runtime = new HostileRuntimeComponent({ x: actor.pos.x, y: actor.pos.y }, tilesPerSec * tileWidth)
    actor.addComponent(runtime)
    return runtime
  }

  /** Hold what the last frame moved to the ground it may stand on, and take the tile there. */
  private stand(
    actor: Actor,
    hostile: HostileComponent,
    runtime: HostileRuntimeComponent,
    heroes: readonly Actor[],
  ): void {
    // The round of a patrol is drawn by the author, over water too.
    runtime.ashore ??= hostile.behaviour !== 'patrol' && keepsAshore(this.mapResource, actor)
    this.stepper.take(actor, runtime.ashore)
    this.stepper.settle(actor, runtime.last)
    if (this.stepper.claim(actor, heroes)) {
      runtime.ashore = null
      runtime.yields = false
    } else this.yieldTile(actor, runtime, heroes)
  }

  /**
   * Block nothing while on the tile of the hero, and until they are off it. The
   * tile it came from would else stay closed behind it: with a chest or the edge
   * of the map on the other sides, the hero could not get away.
   */
  private yieldTile(actor: Actor, runtime: HostileRuntimeComponent, heroes: readonly Actor[]): void {
    const isOnHero = this.stepper.sharesTile(actor, heroes)
    const yields = isOnHero && (runtime.yields || !this.stepper.isOnItsTile(actor))
    if (yields === runtime.yields) return
    runtime.yields = yields
    sayMoved(this.events, actor, yields)
  }

  /**
   * Show the way it went in the last frame, which a wall, somebody in front of
   * it or a push may have made another than it wanted. A push turns nobody
   * and moves no feet.
   */
  private look(actor: Actor, runtime: HostileRuntimeComponent, dx: number, dy: number, elapsedMs: number): void {
    const { gait } = runtime
    const wasMoving = gait.moving
    if (!wasMoving && dx === 0 && dy === 0) return
    if (actor.has(KnockbackComponent)) haltGait(gait)
    else trackGait(gait, dx, dy, elapsedMs, runtime.speedPxPerSec)
    if (gait.moving) walkFigure(actor, this.mapResource, gait.facing)
    else if (wasMoving) standFigure(actor)
  }

  /** Write the hostile's velocity for this tick. */
  private steer(
    actor: Actor,
    hostile: HostileComponent,
    runtime: HostileRuntimeComponent,
    hasPlayer: boolean,
    isBusy: boolean,
    nowMs: number,
  ): void {
    actor.vel.x = 0
    actor.vel.y = 0
    if (hostile.behaviour === 'stationary') return
    if (actor.has(SeesStarsComponent)) {
      runtime.closerAtMs = nowMs
      return
    }
    if (isBusy && hostile.behaviour === 'chase') {
      // Standing still now does not count as not getting there.
      if (!runtime.goesHome) runtime.closerAtMs = nowMs
      return
    }
    const goal =
      hostile.behaviour === 'patrol'
        ? this.nextWaypoint(actor, runtime, nowMs)
        : this.chaseGoal(actor, hostile, runtime, hasPlayer, nowMs)
    if (goal) this.walkToward(actor, goal, runtime.speedPxPerSec)
  }

  /** Where a chaser goes: to the hero it can see, home when it cannot get to them, nowhere otherwise. */
  private chaseGoal(
    actor: Actor,
    hostile: HostileComponent,
    runtime: HostileRuntimeComponent,
    hasPlayer: boolean,
    nowMs: number,
  ): FootPoint | null {
    const { width, height } = this.stepper.size
    const away = hasPlayer ? distance(actor.pos, this.playerFeet) : Number.POSITIVE_INFINITY
    if (away <= hostile.aggroTiles * width) {
      const there = away < CHASE_STOP_TILES * width
      if (there) cameCloser(runtime, this.playerFeet, away, nowMs)
      runtime.goesHome = !there && !this.getsCloser(runtime, this.playerFeet, away, nowMs)
      if (there) return null
      if (!runtime.goesHome) return this.playerFeet
    }
    const home = runtime.goesHome ? actor.get(HomeTileComponent) : null
    if (!home) return null
    this.goal.x = (home.tileX + 0.5) * width
    this.goal.y = (home.tileY + 0.5) * height
    return distance(actor.pos, this.goal) > HOME_ARRIVE_TILES * width ? this.goal : null
  }

  /**
   * The waypoint the hostile is walking toward, advancing the cursor when
   * it has arrived or cannot get there. `null` when the route is empty — a
   * `patrol` hostile with no route stands still rather than walking to the
   * origin.
   */
  private nextWaypoint(actor: Actor, runtime: HostileRuntimeComponent, nowMs: number): FootPoint | null {
    const waypoints = actor.get(NpcRouteComponent)?.waypoints ?? []
    if (waypoints.length === 0) return null

    const { width, height } = this.stepper.size
    const index = runtime.waypointIndex % waypoints.length
    const waypoint = waypoints[index]
    this.goal.x = (waypoint.tileX + 0.5) * width
    this.goal.y = (waypoint.tileY + 0.5) * height
    const away = distance(actor.pos, this.goal)
    const arrived = away <= WAYPOINT_ARRIVE_TILES * width
    if (arrived || !this.getsCloser(runtime, this.goal, away, nowMs)) {
      runtime.waypointIndex = (index + 1) % waypoints.length
      runtime.closestPx = Number.POSITIVE_INFINITY
    }
    return this.goal
  }

  /** Whether the hostile, `away` px from `goal`, still has a chance to get there. A goal that moved on is a new one. */
  private getsCloser(runtime: HostileRuntimeComponent, goal: FootPoint, away: number, nowMs: number): boolean {
    const { width } = this.stepper.size
    const moved = Math.hypot(goal.x - runtime.goalX, goal.y - runtime.goalY) > width
    if (moved || (!runtime.goesHome && away < runtime.closestPx - CLOSER_TILES * width)) {
      cameCloser(runtime, goal, away, nowMs)
    }
    return nowMs - runtime.closerAtMs <= GIVE_UP_MS
  }

  /** The straight way to `goal`, or along what is in the way of it. */
  private walkToward(actor: Actor, goal: FootPoint, speed: number): void {
    const { pos, vel } = actor
    const dx = goal.x - pos.x
    const dy = goal.y - pos.y
    const length = Math.hypot(dx, dy)
    if (length < 0.001) return
    const wallX = dx !== 0 && this.stepper.isBlocked(pos, 'x', Math.sign(dx))
    const wallY = dy !== 0 && this.stepper.isBlocked(pos, 'y', Math.sign(dy))
    if (!wallX && !wallY) {
      vel.x = (dx / length) * speed
      vel.y = (dy / length) * speed
      return
    }
    if (!wallX) vel.x = slide(dx, speed)
    if (!wallY) vel.y = slide(dy, speed)
    const { width, height } = this.stepper.size
    const column = Math.floor(pos.x / width)
    const row = Math.floor(pos.y / height)
    // Half in front of a gap: line up with it. Else one waits beside every doorway whose hero stands a bit off its middle.
    if (wallX && this.stepper.isOpen(column + Math.sign(dx), row)) {
      const aside = (row + 0.5) * height - pos.y
      if (Math.floor(goal.y / height) === row || aside * dy > 0) vel.y = slide(aside, speed)
    } else if (wallY && this.stepper.isOpen(column, row + Math.sign(dy))) {
      const aside = (column + 0.5) * width - pos.x
      if (Math.floor(goal.x / width) === column || aside * dx > 0) vel.x = slide(aside, speed)
    }
  }

  /**
   * One that walks comes near enough by itself. One that stands is a wall, and a
   * wall stops the hero further off than that, so there it is enough to be against it.
   */
  private touches(actor: Actor, runtime: HostileRuntimeComponent, tileWidth: number): boolean {
    if (distance(actor.pos, this.playerFeet) <= CONTACT_TILES * tileWidth) return true
    return !runtime.gait.moving && actor.has(CollisionComponent) && this.stepper.isAgainst(actor, this.playerFeet)
  }

  /** Emit contact damage when the hostile is touching `player` and they can be hit. */
  private tryContactHit(
    actor: Actor,
    hostile: HostileComponent,
    runtime: HostileRuntimeComponent,
    player: Actor,
    nowMs: number,
    tileWidth: number,
  ): void {
    if (hostile.contactDamage <= 0) return
    // No hurtbox means the hero cannot be hurt at all — the same
    // presence-as-data rule a swing obeys, read from the other side.
    if (!player.get(HurtboxComponent)) return
    if (nowMs < heroFight(player).safeUntilMs) return
    actorFoot(player, this.playerFeet)
    if (!this.touches(actor, runtime, tileWidth)) return
    if (isInvulnerable(player, nowMs)) return

    keepSafe(player, nowMs, hostile.attackEveryMs)
    // Not `stats.attack` on top: "Touch damage" is what the page of an enemy promises.
    sayHit(this.events, { target: player, source: actor, amount: hostile.contactDamage })
  }
}

/** Nobody hurts `hero` for `ms` from now. What is left of a longer time stays. */
function keepSafe(hero: Actor, nowMs: number, ms: number): void {
  const fight = heroFight(hero)
  fight.safeUntilMs = Math.max(fight.safeUntilMs, nowMs + ms)
}

/** Pixel distance between two foot points. */
function distance(a: Readonly<FootPoint>, b: Readonly<FootPoint>): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function cameCloser(runtime: HostileRuntimeComponent, goal: FootPoint, away: number, nowMs: number): void {
  runtime.goalX = goal.x
  runtime.goalY = goal.y
  runtime.closestPx = away
  runtime.closerAtMs = nowMs
}

/** The speed for the `way` that is left along a wall. */
function slide(way: number, speed: number): number {
  return Math.sign(way) * Math.min(speed, Math.abs(way) * SLIDE_PER_SEC)
}
