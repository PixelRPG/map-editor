import { Actor, Circle, Color, CollisionType, type Scene, Rectangle, vec } from 'excalibur'
import { NpcRouteComponent, type NpcWaypoint, type RouteOverlayEntry, zFor } from '../components/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { findPlacementActor } from './selection-highlight.ts'

/**
 * Route overlay — the path a selected person walks, drawn on the map
 * while that person is selected in edit mode.
 *
 * Built from a handful of actors (one dot per waypoint, one thin
 * rectangle per leg) instead of a per-frame line draw: the pieces are
 * made when the selection or the route changes and then just sit in the
 * scene, so a frame costs nothing and allocates nothing. The route is a
 * loop because that is what `NpcMovementSystem` walks.
 */

/** Whether the person walks a route that has something to draw. */
export function routeToDraw(target: Actor): readonly NpcWaypoint[] | null {
  const route = target.get(NpcRouteComponent)
  if (!route || route.behavior !== 'route' || route.waypoints.length === 0) return null
  return route.waypoints
}

/** Centre of a tile in scene pixels — the same point `NpcMovementSystem` walks to. */
function centre(point: NpcWaypoint, tileWidth: number, tileHeight: number): { x: number; y: number } {
  return { x: point.tileX * tileWidth + tileWidth / 2, y: point.tileY * tileHeight + tileHeight / 2 }
}

/** The dots and legs of one route, ready to add to a scene. */
export function createRouteOverlay(
  placementId: string,
  waypoints: readonly NpcWaypoint[],
  tileWidth: number,
  tileHeight: number,
): Actor[] {
  const color = Color.fromHex(EDITOR_CONSTANTS.ROUTE_OVERLAY_COLOR)
  // Under the hero-plane actors (zFor('hero') + 1..99), over the tile planes,
  // so the walker and everyone else stay readable on top of their own route.
  const z = zFor('hero') + 0.5
  const actors: Actor[] = []
  const points = waypoints.map((w) => centre(w, tileWidth, tileHeight))
  if (points.length > 1) {
    for (let i = 0; i < points.length; i++) {
      const a = points[i]
      const b = points[(i + 1) % points.length]
      // A two-point route is one leg walked there and back, not two stacked.
      if (points.length === 2 && i === 1) break
      const dx = b.x - a.x
      const dy = b.y - a.y
      const length = Math.hypot(dx, dy)
      if (length === 0) continue
      const leg = new Actor({
        name: `route-leg:${placementId}:${i}`,
        pos: vec((a.x + b.x) / 2, (a.y + b.y) / 2),
        width: length,
        height: EDITOR_CONSTANTS.ROUTE_OVERLAY_LINE_WIDTH,
        collisionType: CollisionType.PreventCollision,
      })
      leg.rotation = Math.atan2(dy, dx)
      leg.graphics.use(new Rectangle({ width: length, height: EDITOR_CONSTANTS.ROUTE_OVERLAY_LINE_WIDTH, color }))
      leg.z = z
      actors.push(leg)
    }
  }
  points.forEach((p, i) => {
    // The first stop is where the person stands: a hollow ring, so the sprite shows through.
    const first = i === 0
    const radius = EDITOR_CONSTANTS.ROUTE_OVERLAY_DOT_RADIUS * (first ? 2.5 : 1)
    const dot = new Actor({
      name: `route-dot:${placementId}:${i}`,
      pos: vec(p.x, p.y),
      width: radius * 2,
      height: radius * 2,
      collisionType: CollisionType.PreventCollision,
    })
    dot.graphics.use(
      first
        ? new Circle({
            radius,
            color: Color.Transparent,
            strokeColor: color,
            lineWidth: EDITOR_CONSTANTS.ROUTE_OVERLAY_LINE_WIDTH,
          })
        : new Circle({ radius, color }),
    )
    dot.z = z + 0.1
    actors.push(dot)
  })
  return actors
}

/** Take one entry's pieces out of the scene. */
function dropEntry(entry: RouteOverlayEntry): void {
  for (const actor of entry.actors) actor.kill()
}

/**
 * Reconcile the pool with the people that should show a route now:
 * `selectedIds` outside a run, nothing during one. Adds overlays for
 * newly selected people, drops those of deselected ones, and rebuilds
 * one whose route was edited or whose body was replaced.
 */
export function refreshRouteOverlays(
  scene: Scene,
  pool: Map<string, RouteOverlayEntry>,
  selectedIds: readonly string[],
  tileWidth: number,
  tileHeight: number,
): void {
  const want = new Set(selectedIds)
  for (const [id, entry] of pool) {
    if (!want.has(id) || entry.target.isKilled || routeToDraw(entry.target) !== entry.waypoints) {
      dropEntry(entry)
      pool.delete(id)
    }
  }
  for (const id of selectedIds) {
    if (pool.has(id)) continue
    const target = findPlacementActor(scene, id)
    if (!target) continue
    const waypoints = routeToDraw(target)
    if (!waypoints) continue
    const actors = createRouteOverlay(id, waypoints, tileWidth, tileHeight)
    for (const actor of actors) scene.add(actor)
    pool.set(id, { actors, target, waypoints })
  }
}

/**
 * Whether any pooled overlay no longer matches its person — a cheap
 * identity check, so the system can poll it every tick without
 * allocating and only rebuild when the route actually changed.
 */
export function routeOverlaysStale(pool: ReadonlyMap<string, RouteOverlayEntry>): boolean {
  for (const entry of pool.values()) {
    if (entry.target.isKilled || routeToDraw(entry.target) !== entry.waypoints) return true
  }
  return false
}
