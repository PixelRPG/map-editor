import { Actor, CollisionType, type Entity, type Scene } from 'excalibur'
import { CompanionComponent } from '../components/companion.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import { NpcWalkComponent } from '../components/npc-walk.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MoveStep } from '../types/data/move-route.ts'
import { actorFootOffset, actorTile } from './actor-tile.ts'
import { rememberHome } from './home-tile.ts'
import { isRuntimeModeActive } from './runtime-mode.ts'

export interface MoveRouteOptions {
  /** Walk through walls, things and people. The edge of the map still stops it. */
  throughWalls?: boolean
  /** Whose scene it is. Their hero stops a walk that does not go through walls, the others make room. Absent = every hero stops it. */
  starter?: string
}

/**
 * Walk `entity` along `steps`. The one way to start a move route.
 *
 * Returns the route's id. Exactly one `MOVE_ROUTE_FINISHED` with that
 * `routeId` follows, however the route ends, and never before this call has
 * returned: a caller that waits can store the id first.
 *
 * Returns `null` when nothing was started, and then no event follows: no
 * run is on, there are no steps, or the entity is not an actor of this scene
 * that can move (`MovementComponent` with a speed).
 *
 * A route that is already on the actor is replaced: it ends with
 * `replaced`, and the new one first finishes the tile the actor is on its
 * way to.
 *
 * For the hero, pass the actor of the player whose trigger started the
 * scene. A scene drives one hero, so a route never walks anyone else's.
 */
export function startMoveRoute(
  scene: Scene,
  entity: Entity,
  steps: readonly MoveStep[],
  options: MoveRouteOptions = {},
): number | null {
  if (!(entity instanceof Actor) || entity.scene !== scene || !entity.isActive) return null
  if (steps.length === 0 || !isRuntimeModeActive(scene)) return null
  const speed = entity.get(MovementComponent)?.tilesPerSec ?? 0
  const size = scene.tileMaps[0]
  if (!(speed > 0) || !size) return null

  const previous = entity.get(MoveRouteComponent)
  // A listener reacting to the end of a route while it is still being taken
  // off cannot put a new one on: the removal would take that one with it.
  if (previous?.over) return null

  const route = new MoveRouteComponent(steps, options.throughWalls ?? false, 0, 0, options.starter)
  const npc = entity.get(NpcWalkComponent)
  if (previous?.walking) {
    finishTileFirst(entity, route, previous.targetX, previous.targetY, speed * size.tileWidth)
  } else if (!previous && npc?.moving) {
    finishTileFirst(entity, route, npc.targetX, npc.targetY, npc.speedPxPerSec)
  } else if (!previous && entity.get(CompanionComponent)?.walking) {
    const at = entity.get(TileTransformComponent)
    const x = ((at?.tileX ?? 0) + 0.5) * size.tileWidth
    const y = ((at?.tileY ?? 0) + 0.5) * size.tileHeight - actorFootOffset(entity)
    finishTileFirst(entity, route, x, y, speed * size.tileWidth)
  } else {
    route.targetX = entity.pos.x
    route.targetY = entity.pos.y
  }
  const at = actorTile(route.targetX, route.targetY, actorFootOffset(entity), size.tileWidth, size.tileHeight)
  route.tileX = at.tileX
  route.tileY = at.tileY

  rememberHome(entity)
  if (previous) entity.removeComponent(MoveRouteComponent, true)
  // The route checks each tile before it claims it, so the body must not
  // collide on top of that: a foot box standing off centre would catch on a
  // corner and never arrive.
  route.collisionType = entity.body.collisionType
  entity.body.collisionType = CollisionType.PreventCollision
  entity.addComponent(route)
  return route.id
}

/** The actor was between two tiles when the route took it over: its first leg is the rest of that tile. */
function finishTileFirst(actor: Actor, route: MoveRouteComponent, x: number, y: number, pxPerSec: number): void {
  const dx = x - actor.pos.x
  const dy = y - actor.pos.y
  const distance = Math.hypot(dx, dy)
  route.targetX = x
  route.targetY = y
  if (distance === 0) return
  route.walking = true
  route.legMs = (distance / pxPerSec) * 1000
  route.velX = (dx / distance) * pxPerSec
  route.velY = (dy / distance) * pxPerSec
}
