import { sayMoved } from '../services/body-name.ts'
import {
  type Actor,
  type Entity,
  type EventEmitter,
  type Query,
  type Scene,
  System,
  SystemType,
  type World,
} from 'excalibur'
import { CompanionComponent } from '../components/companion.component.ts'
import { ControlLockComponent } from '../components/control-lock.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { actorFootOffset, actorTile, type TileCoord } from '../services/actor-tile.ts'
import { standFigure, turnFigure, walkFigure } from '../services/figure-picture.ts'
import { isHeroOf, sitsOut, standingHeroes } from '../services/heroes.ts'
import { moveAside } from '../services/carrying.ts'
import { heroTile, makeRoom, restOf } from '../services/make-room.ts'
import { isRouteTileOpen } from '../services/move-route-path.ts'
import type { Facing } from '../types/data/Facing.ts'
import { EngineEvent, type EngineEventMap, type MoveRouteEnd } from '../types/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { DIR_DX, DIR_DY, DIR_OF, FACING_OF } from '../utils/npc-walk.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

type RouteQuery = Query<typeof MoveRouteComponent>
type PlayerQuery = Query<typeof PlayerComponent>

/** The part of a tile an actor may be moved ahead to catch up with a late frame; less than half, so no tile is ever skipped. */
const CATCH_UP_SHARE = 1 / 3

/**
 * Walks every actor that carries a {@link MoveRouteComponent}, one tile at
 * a time. `startMoveRoute` puts the component on; this system takes it off
 * and announces every end with one `MOVE_ROUTE_FINISHED`.
 *
 * **A leg is a timer.** A tile takes `1 / tilesPerSec`, a pause its `ms`,
 * and the frame that uses the time up decides what comes next; every other
 * frame is one subtraction. The actor gets the velocity that brings it to
 * the tile's centre in that time and is set onto the centre when it is over.
 * So a push, a wall or a lost velocity cannot keep a route from ending, and
 * the tiles a route visits do not depend on the frame rate or on where
 * inside its tile the actor started. They follow from the steps, the start
 * tile, the map and who stands in the way, which every peer has.
 *
 * **The time limit** is charged when a leg begins, from its planned length:
 * a tile that no longer fits into `MOVE_ROUTE_MAX_MS` is not entered, so a
 * route cut short stands on a tile, the same one everywhere.
 *
 * **Distance to a player does not matter.** `NpcMovementSystem` lets people
 * far from every player stand; a route is part of a scene someone may be
 * waiting for, so it walks wherever the actor is.
 */
export class MoveRouteSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private scene: Scene | null = null
  private routes: RouteQuery | null = null
  private players: PlayerQuery | null = null
  private readonly subscriptions = new SubscriptionScope()
  private readonly feet: TileCoord = { tileX: 0, tileY: 0 }
  /** The actor left the world, or something else took the component off. */
  private readonly onRemoved = (entity: Entity): void => {
    const route = entity.get(MoveRouteComponent)
    // `entity.scene` is cleared before the queries hear about a despawn.
    if (route && !route.over) this.close(entity as Actor, route, entity.scene ? 'replaced' : 'despawned')
  }

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.routes = world.queryManager.createQuery([MoveRouteComponent])
    this.players = world.queryManager.createQuery([PlayerComponent])
    this.routes.entityRemoved$.subscribe(this.onRemoved)
    // Heard rather than polled: a restart leaves and re-enters the run within
    // one tick, and no update would see it end in between.
    this.subscriptions.add(
      SessionState.subscribe(scene, RuntimeModeComponent, (mode) => {
        if (!mode) this.endAll('stopped')
      }),
      this.events.on(EngineEvent.FRAME_SKIPPED, ({ elapsedMs }) => {
        this.carry(elapsedMs)
        this.onUpdate(elapsedMs)
      }),
    )
  }

  /** The map is being left; a run waiting for one of its routes must hear about it. */
  public dispose(): void {
    this.subscriptions.closeAll()
    this.endAll('map-changed')
    this.routes?.entityRemoved$.unsubscribe(this.onRemoved)
    this.routes = null
    this.players = null
    this.scene = null
  }

  public onUpdate(elapsedMs: number): void {
    const entities = this.routes?.entities
    if (!entities) return
    // The query hands out a new array when it changes, so an end inside the loop is safe.
    for (let i = 0; i < entities.length; i++) {
      const route = entities[i].get(MoveRouteComponent)
      if (route && !route.over) this.advance(entities[i] as Actor, route, elapsedMs)
    }
  }

  /** What `MotionSystem` does with the velocity in a frame that is drawn. */
  private carry(elapsedMs: number): void {
    for (const entity of this.routes?.entities ?? []) {
      const route = entity.get(MoveRouteComponent)
      if (!route) continue
      const actor = entity as Actor
      actor.pos.x += (route.velX * elapsedMs) / 1000
      actor.pos.y += (route.velY * elapsedMs) / 1000
    }
  }

  private advance(actor: Actor, route: MoveRouteComponent, elapsedMs: number): void {
    route.legMs -= elapsedMs
    if (route.legMs <= 0) {
      if (route.walking) land(actor, route)
      const end = this.nextLeg(actor, route)
      if (end) {
        this.end(actor, route, end)
        return
      }
      if (!route.walking) standFigure(actor)
    }
    // Every frame, because a hit reaction leaves the velocity at zero.
    actor.vel.x = route.velX
    actor.vel.y = route.velY
  }

  /** Begin the next tile or pause; steps that take no time are done on the way. The reason when the route is over. */
  private nextLeg(actor: Actor, route: MoveRouteComponent): MoveRouteEnd | null {
    for (;;) {
      const step = route.steps[route.stepIndex]
      if (!step) return 'completed'
      if (step.kind === 'walk') {
        if (route.tilesLeft === 0) {
          route.tilesLeft = step.tiles
          const hero = actor.get(PlayerActorComponent)
          if (hero) hero.facing = step.dir
        }
        const dir = DIR_OF[step.dir]
        if (this.canEnter(actor, route, route.tileX + DIR_DX[dir], route.tileY + DIR_DY[dir])) {
          const tileMs = 1000 / (actor.get(MovementComponent)?.tilesPerSec ?? 0)
          if (!(tileMs <= route.leftMs)) return 'time-limit'
          if (--route.tilesLeft === 0) route.stepIndex++
          this.claim(actor, route, dir, tileMs)
          return null
        }
        // Something is in the way: this step is over, the route is not.
        this.turn(actor, step.dir)
        route.tilesLeft = 0
      } else if (step.kind === 'face') {
        this.turn(actor, step.dir)
      } else if (step.ms > 0) {
        if (route.leftMs <= 0) return 'time-limit'
        const ms = Math.min(step.ms, route.leftMs)
        // A pause that was cut leaves its step unfinished, so the next decision ends the route.
        if (ms === step.ms) route.stepIndex++
        route.leftMs -= ms
        route.legMs += ms
        return null
      }
      route.stepIndex++
    }
  }

  private claim(actor: Actor, route: MoveRouteComponent, dir: number, tileMs: number): void {
    const tw = this.mapResource.mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    const th = this.mapResource.mapData?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    route.tileX += DIR_DX[dir]
    route.tileY += DIR_DY[dir]
    route.targetX = route.tileX * tw + tw / 2
    route.targetY = route.tileY * th + th / 2 - actorFootOffset(actor)
    route.velX = ((route.targetX - actor.pos.x) / tileMs) * 1000
    route.velY = ((route.targetY - actor.pos.y) / tileMs) * 1000
    route.walking = true
    // `PlayerSystem` shows the hero's picture.
    if (!actor.has(PlayerActorComponent)) walkFigure(actor, this.mapResource, FACING_OF[dir])
    // `legMs` is at or below 0 here: what the last leg ran over comes off this one.
    const lateS = Math.min(-route.legMs, tileMs * CATCH_UP_SHARE) / 1000
    route.legMs += tileMs
    route.leftMs -= tileMs
    actor.pos.x += route.velX * lateS
    actor.pos.y += route.velY * lateS

    const at = actor.get(TileTransformComponent)
    if (!at) return
    at.tileX = route.tileX
    at.tileY = route.tileY
    sayMoved(this.events, actor)
    this.clearTheWay(route, FACING_OF[dir])
  }

  /**
   * Whoever stands where somebody is led makes room, but for whoever began the scene:
   * that hero is as much in the way as in a game for one. Nobody is moved who can walk
   * themselves, and nobody for a hero: those walk through each other.
   */
  private clearTheWay(route: MoveRouteComponent, dir: Facing): void {
    const { scene } = this
    if (!scene || route.starter === null || !SessionState.get(scene, ControlLockComponent)) return
    for (const hero of standingHeroes(scene)) {
      if (isHeroOf(hero, route.starter) || hero.has(MoveRouteComponent)) continue
      const { tileX, tileY } = heroTile(hero, this.mapResource)
      if (tileX === route.tileX && tileY === route.tileY) makeRoom(scene, this.mapResource, hero, route, dir)
    }
  }

  /**
   * Through walls, only the edge of the map stops a route. Otherwise a wall,
   * a solid thing or the tile of the player whose scene it is does. A player counts by
   * tile, not by pixel, so a peer that sees them a little to the side
   * decides the same. Heroes walk through each other, so none stops a hero.
   */
  private canEnter(actor: Actor, route: MoveRouteComponent, x: number, y: number): boolean {
    // What can be carried goes aside, and one never stops for it.
    if (this.scene) moveAside(this.scene, this.mapResource, { tileX: x, tileY: y }, restOf(route))
    if (!isRouteTileOpen(this.mapResource, x, y, route.throughWalls, canSwim(actor), route)) return false
    if (route.throughWalls || actor.has(PlayerComponent)) return true
    const players = this.players?.entities ?? []
    const tw = this.mapResource.mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    const th = this.mapResource.mapData?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    for (const entity of players) {
      const player = entity as Actor
      if (player === actor || !player.pos || sitsOut(player)) continue
      if (route.starter !== null && !isHeroOf(player, route.starter)) continue
      const feet = actorTile(player.pos.x, player.pos.y, actorFootOffset(player), tw, th, this.feet)
      if (feet.tileX === x && feet.tileY === y) return false
    }
    return true
  }

  /** Look toward `dir` on the spot. */
  private turn(actor: Actor, dir: Facing): void {
    const hero = actor.get(PlayerActorComponent)
    if (hero) hero.facing = dir
    else turnFigure(actor, this.mapResource, dir)
  }

  private endAll(reason: MoveRouteEnd): void {
    for (const entity of this.routes?.entities ?? []) {
      const route = entity.get(MoveRouteComponent)
      if (route && !route.over) this.end(entity as Actor, route, reason)
    }
  }

  /** Take the component off, then say so: a listener may start the next route right away. */
  private end(actor: Actor, route: MoveRouteComponent, reason: MoveRouteEnd): void {
    route.over = true
    actor.removeComponent(MoveRouteComponent, true)
    this.close(actor, route, reason)
  }

  private close(actor: Actor, route: MoveRouteComponent, reason: MoveRouteEnd): void {
    route.over = true
    // A replaced route's tile is finished by the one that took over.
    if (route.walking && reason !== 'replaced') land(actor, route)
    actor.vel.x = 0
    actor.vel.y = 0
    if (reason === 'completed' || reason === 'time-limit') standFigure(actor)
    if (route.collisionType !== null) actor.body.collisionType = route.collisionType
    this.events.emit(EngineEvent.MOVE_ROUTE_FINISHED, { routeId: route.id, entityId: actor.id, reason })
  }
}

/** The hero, and whoever comes along with them. */
function canSwim(actor: Actor): boolean {
  return actor.has(PlayerComponent) || actor.has(CompanionComponent)
}

/** Put the actor on the centre of the tile it was walking to. */
function land(actor: Actor, route: MoveRouteComponent): void {
  actor.pos.x = route.targetX
  actor.pos.y = route.targetY
  route.walking = false
  route.velX = 0
  route.velY = 0
}
