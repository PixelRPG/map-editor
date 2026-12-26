import {
  Actor,
  Circle,
  Color,
  CollisionType,
  type Entity,
  type Graphic,
  Polygon,
  type Scene,
  Rectangle,
  type Vector,
  vec,
} from 'excalibur'
// combat-boundary-ok: 2026-12-24, removed when walkers are claimed by a neutral marker
import { HostileComponent } from '../components/hostile.component.ts'
import { SightComponent } from '../components/sight.component.ts'
import {
  CollisionComponent,
  EntityStatesComponent,
  MovementComponent,
  NpcRouteComponent,
  type NpcWaypoint,
  PlacementIdComponent,
  type RouteOverlayEntry,
  type WalkPreview,
  zFor,
} from '../components/index.ts'
import {
  conditionStateFor,
  EMPTY_HELD,
  EMPTY_WORLD,
  initialFlagValues,
  type WorldRecord,
} from '../components/game-save-state.component.ts'
import { effectiveComponents, matchState } from '../entity/state-overlay.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { DIR_DX, DIR_DY, DIR_OF } from '../utils/npc-walk.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import type { TileCoord } from './actor-tile.ts'
import { placementById } from './map-lookup.ts'
import { isRouteTileOpen, missedStops, traceWalk, type WalkPath } from './move-route-path.ts'
import { findPlacementActor } from './selection-highlight.ts'
import { isTileOpen } from './tile-entry.ts'

/**
 * Route overlay — the path a selected person patrols, how far a selected enemy
 * sees, or the way of the walk whose card is open, drawn on the map in edit mode.
 *
 * Built from a handful of actors (a marker per stop, one thin rectangle per
 * leg) instead of a per-frame line draw: the pieces are made when what they
 * show changes and then just sit in the scene, so a frame costs nothing and
 * allocates nothing.
 */

/** Whether somebody walks a round: a person by their route, an enemy by its own behaviour. */
function isOnRound(target: Entity): boolean {
  const hostile = target.get(HostileComponent)
  return hostile ? hostile.behaviour === 'patrol' : target.get(NpcRouteComponent)?.behavior === 'route'
}

/** The stops of somebody who walks a round, or `null` when there is nothing to draw. */
function routeToDraw(target: Actor): readonly NpcWaypoint[] | null {
  const route = target.get(NpcRouteComponent)
  if (!route || route.waypoints.length === 0 || !isOnRound(target)) return null
  return route.waypoints
}

/** What the selection of `target` draws: the stops of its round, or how far it sees; `null` for nothing. */
function sourceOf(target: Actor): readonly NpcWaypoint[] | number | null {
  return routeToDraw(target) ?? (target.get(SightComponent)?.tiles || null)
}

/** Centre of a tile in scene pixels — the same point the walkers walk to. */
function centre(point: TileCoord, tileWidth: number, tileHeight: number): Vector {
  return vec(point.tileX * tileWidth + tileWidth / 2, point.tileY * tileHeight + tileHeight / 2)
}

/** One piece of an overlay: a graphic that nothing collides with. */
function piece(name: string, pos: Vector, graphic: Graphic, rotation = 0, lift = 0): Actor {
  const actor = new Actor({
    name,
    pos,
    width: graphic.width,
    height: graphic.height,
    collisionType: CollisionType.PreventCollision,
  })
  actor.graphics.use(graphic)
  actor.rotation = rotation
  // Under the hero-plane actors (zFor('hero') + 1..99), over the tile planes,
  // so the walker and everyone else stay readable on top of their own route.
  actor.z = zFor('hero') + 0.5 + lift
  return actor
}

function overlayColor(): Color {
  return Color.fromHex(EDITOR_CONSTANTS.ROUTE_OVERLAY_COLOR)
}

/** A straight piece of line. In whole pixels: a picture of a part of one cannot be made, and a slanted line has any length. */
function line(length: number): Rectangle {
  return new Rectangle({
    width: Math.max(1, Math.round(length)),
    height: EDITOR_CONSTANTS.ROUTE_OVERLAY_LINE_WIDTH,
    color: overlayColor(),
  })
}

/** A ring of `tiles` around an enemy: whoever comes inside is noticed. As wide as it is asked, whatever its height. */
export function sightRing(tiles: number, tileWidth: number): Circle {
  const color = Color.fromHex(EDITOR_CONSTANTS.SIGHT_OVERLAY_COLOR)
  return new Circle({
    radius: tiles * tileWidth,
    color: new Color(color.r, color.g, color.b, 0.1),
    strokeColor: color,
    lineWidth: EDITOR_CONSTANTS.ROUTE_OVERLAY_LINE_WIDTH,
  })
}

/** The line from `a` to `b`. */
function leg(name: string, a: Vector, b: Vector): Actor {
  const delta = b.sub(a)
  return piece(name, a.add(b).scale(0.5), line(delta.magnitude), Math.atan2(delta.y, delta.x))
}

const RING_RADIUS = EDITOR_CONSTANTS.ROUTE_OVERLAY_DOT_RADIUS * 2.5

/** Where someone stands before setting off: a hollow ring, so the sprite shows through. */
function ring(name: string, pos: Vector): Actor {
  const graphic = new Circle({
    radius: RING_RADIUS,
    color: Color.Transparent,
    strokeColor: overlayColor(),
    lineWidth: EDITOR_CONSTANTS.ROUTE_OVERLAY_LINE_WIDTH,
  })
  return piece(name, pos, graphic, 0, 0.1)
}

/** A cross: a stop nobody gets to. Another shape than the dot, not another colour. */
function cross(name: string, pos: Vector, size: number): Actor[] {
  return [Math.PI / 4, -Math.PI / 4].map((rotation, i) => piece(`${name}:${i}`, pos, line(size), rotation, 0.3))
}

/**
 * The dots and legs of one patrol, ready to add to a scene. It is a loop,
 * because that is what is walked. The stops in `missed` get a cross.
 */
export function createRouteOverlay(
  placementId: string,
  waypoints: readonly NpcWaypoint[],
  tileWidth: number,
  tileHeight: number,
  missed: ReadonlySet<number> = new Set(),
): Actor[] {
  const actors: Actor[] = []
  const points = waypoints.map((w) => centre(w, tileWidth, tileHeight))
  if (points.length > 1) {
    for (let i = 0; i < points.length; i++) {
      const a = points[i]
      const b = points[(i + 1) % points.length]
      // A two-point route is one leg walked there and back, not two stacked.
      if (points.length === 2 && i === 1) break
      if (a.equals(b)) continue
      actors.push(leg(`route-leg:${placementId}:${i}`, a, b))
    }
  }
  points.forEach((p, i) => {
    const name = `route-dot:${placementId}:${i}`
    if (missed.has(i)) actors.push(...cross(`route-miss:${placementId}:${i}`, p, Math.min(tileWidth, tileHeight) * 0.9))
    if (i === 0) actors.push(ring(name, p))
    else if (!missed.has(i)) {
      const dot = new Circle({ radius: EDITOR_CONSTANTS.ROUTE_OVERLAY_DOT_RADIUS, color: overlayColor() })
      actors.push(piece(name, p, dot, 0, 0.1))
    }
  })
  return actors
}

/**
 * The way of one walk: a ring at the start, a line, an arrow head where the
 * walker ends up and a cross bar wherever a step is cut short. The end and the
 * cuts differ by shape, not by colour. While it `isDrawing`, the start shows
 * before there is a way.
 */
function createWalkOverlay(
  walkerId: string,
  path: WalkPath,
  tileWidth: number,
  tileHeight: number,
  isDrawing = false,
): Actor[] {
  const { tiles, cuts } = path
  if (tiles.length === 1 && cuts.length === 0 && !isDrawing) return []
  const points = tiles.map((t) => centre(t, tileWidth, tileHeight))
  const actors: Actor[] = [ring(`route-dot:${walkerId}:start`, points[0])]
  let from = 0
  for (let i = 1; i < points.length; i++) {
    // A straight stretch is one piece.
    const next = points[i + 1]
    if (next?.sub(points[i]).equals(points[i].sub(points[i - 1]))) continue
    actors.push(leg(`route-leg:${walkerId}:${i}`, points[from], points[i]))
    from = i
  }
  const size = Math.min(tileWidth, tileHeight) * 0.75
  if (points.length > 1) {
    const heading = points[points.length - 1].sub(points[points.length - 2])
    const head = new Polygon({ points: [vec(0, 0), vec(size, size / 2), vec(0, size)], color: overlayColor() })
    actors.push(piece(`route-end:${walkerId}`, points[points.length - 1], head, Math.atan2(heading.y, heading.x), 0.2))
  }
  cuts.forEach((cut, i) => {
    const dir = DIR_OF[cut.dir]
    // At the tile's edge — but on the start tile that is inside the ring, where the bar would not be seen.
    const atStart = cut.tileX === tiles[0].tileX && cut.tileY === tiles[0].tileY
    const clear = atStart ? RING_RADIUS + EDITOR_CONSTANTS.ROUTE_OVERLAY_LINE_WIDTH * 1.5 : 0
    const edge = centre(cut, tileWidth, tileHeight).add(
      vec(DIR_DX[dir] * Math.max(tileWidth / 2, clear), DIR_DY[dir] * Math.max(tileHeight / 2, clear)),
    )
    const bar = new Rectangle({
      width: EDITOR_CONSTANTS.ROUTE_OVERLAY_LINE_WIDTH,
      height: size,
      color: overlayColor(),
    })
    actors.push(piece(`route-cut:${walkerId}:${i}`, edge, bar, Math.atan2(DIR_DY[dir], DIR_DX[dir]), 0.3))
  })
  return actors
}

/** The world a list has made that set `flags`: what belongs to one thing is only its owner's. */
function worldAfter(scene: Scene, { ownerId, flags = {} }: Omit<WalkPreview, 'walks'>): WorldRecord {
  const defs = (scene as Partial<MapScene>).flags ?? []
  const isOwn = (id: string) => defs.find((flag) => flag.id === id)?.scope === 'thing'
  const set = Object.entries(flags)
  return {
    ...EMPTY_WORLD,
    flags: { ...initialFlagValues(defs), ...Object.fromEntries(set.filter(([id]) => !isOwn(id))) },
    things: { [ownerId]: Object.fromEntries(set.filter(([id]) => isOwn(id))) },
  }
}

/** Whether `entity`, the thing `id`, is in the way in `world`; without one, as it stands on the map. */
function isInTheWay(entity: Entity, id: string, world: WorldRecord | null): boolean {
  const own = world && entity.get(EntityStatesComponent)
  if (!own) return entity.has(CollisionComponent)
  const active = matchState(own.states, conditionStateFor(world, id, EMPTY_HELD))
  return effectiveComponents(own.baseComponents, own.states, active?.id ?? null).some(
    ({ type, blocking }) => type === 'collision' && blocking !== false,
  )
}

/** Tiles held by things that block and do not set off by themselves. */
function standingThingTiles(
  scene: Scene,
  mapResource: MapResource,
  walkerId: string | null,
  world: WorldRecord | null = null,
): Set<string> {
  const placements = new Map(mapResource.mapData?.objectPlacements?.map((p) => [p.id, p]))
  const tiles = new Set<string>()
  for (const entity of scene.world.entityManager.entities) {
    const id = entity.get(PlacementIdComponent)?.id
    const at = id === undefined || id === walkerId ? undefined : placements.get(id)
    if (id === undefined || !at) continue
    if (!isInTheWay(entity, id, world)) continue
    if (isOnRound(entity) || (entity.get(NpcRouteComponent)?.behavior ?? 'still') !== 'still') continue
    tiles.add(`${at.tileX},${at.tileY}`)
  }
  return tiles
}

/** The stops of `target`'s round, by index, that it does not get to from where it is placed. */
export function missedStopsOf(scene: Scene, mapResource: MapResource, target: Actor, id: string): Set<number> {
  const stops = target.get(NpcRouteComponent)?.waypoints ?? []
  const start = placementById(mapResource.mapData, id) ?? stops[0]
  if (!start) return new Set()
  const blocked = standingThingTiles(scene, mapResource, id)
  return missedStops(start, stops, (x, y) => isTileOpen(mapResource, x, y, false, start) && !blocked.has(`${x},${y}`))
}

/** The placement that walks the last walk of `preview`; `null` for the player and where nobody is named. */
export function walkerIdOf({ ownerId, walks }: WalkPreview): string | null {
  const walk = walks[walks.length - 1]
  if (!walk || walk.target === 'player') return null
  return (walk.target === 'this' ? ownerId : walk.targetPlacementId) || null
}

/**
 * The way the open walk of `preview` takes from where its walker is placed, or
 * `null` when nobody can say or nobody would move: the player, a thing that is
 * not on this map, one that cannot walk.
 */
export function previewedWalk(
  scene: Scene,
  mapResource: MapResource,
  preview: WalkPreview,
): { walker: Actor; walkerId: string; path: WalkPath } | null {
  const walkerId = walkerIdOf(preview)
  if (!walkerId) return null
  const walker = findPlacementActor(scene, walkerId)
  const placement = placementById(mapResource.mapData, walkerId)
  const speed = walker?.get(MovementComponent)?.tilesPerSec ?? 0
  if (!walker || !placement || !(speed > 0)) return null

  const canEnter = tilesOpenTo(scene, mapResource, preview, placement)
  let path: WalkPath = { tiles: [{ tileX: placement.tileX, tileY: placement.tileY }], cuts: [] }
  for (const walk of preview.walks) {
    if (walkerIdOf({ ...preview, walks: [walk] }) !== walkerId) continue
    path = traceWalk(path.tiles[path.tiles.length - 1], walk.steps, canEnter(walk.throughWalls), 1000 / speed)
  }
  return { walker, walkerId, path }
}

/** Which tiles the open walk of `preview` that sets off on `start` may enter. */
export function tilesOpenTo(
  scene: Scene,
  mapResource: MapResource,
  preview: WalkPreview,
  { tileX, tileY }: Readonly<TileCoord>,
): (throughWalls?: boolean) => (x: number, y: number) => boolean {
  const blocked = standingThingTiles(
    scene,
    mapResource,
    walkerIdOf(preview),
    preview.flags ? worldAfter(scene, preview) : null,
  )
  // Whoever stands there is the walker, or was asked to go.
  blocked.delete(`${tileX},${tileY}`)
  return (through = false) =>
    (x, y) =>
      isRouteTileOpen(mapResource, x, y, through, false, { tileX, tileY }) && (through || !blocked.has(`${x},${y}`))
}

/** Take one entry's pieces out of the scene. */
function dropEntry(entry: RouteOverlayEntry): void {
  for (const actor of entry.actors) actor.kill()
}

/** Whether the pieces of a patrol or a sight no longer match the one they were drawn for. */
function patrolStale(entry: RouteOverlayEntry): boolean {
  return !entry.target || entry.target.isKilled || sourceOf(entry.target) !== entry.drawnFrom
}

/**
 * Reconcile the pool with those that should show a patrol or a sight now:
 * `selectedIds` outside a run, nothing during one. Adds overlays for
 * newly selected people, drops those of deselected ones (and any walk), and
 * rebuilds one whose route was edited or whose body was replaced.
 */
export function refreshRouteOverlays(
  scene: Scene,
  pool: Map<string, RouteOverlayEntry>,
  mapResource: MapResource,
  selectedIds: readonly string[],
  tileWidth: number,
  tileHeight: number,
): void {
  const want = new Set(selectedIds)
  for (const [id, entry] of pool) {
    if (!want.has(id) || patrolStale(entry)) {
      dropEntry(entry)
      pool.delete(id)
    }
  }
  for (const id of selectedIds) {
    if (pool.has(id)) continue
    const target = findPlacementActor(scene, id)
    if (!target) continue
    const source = sourceOf(target)
    if (source === null) continue
    const actors =
      typeof source === 'number'
        ? [piece(`route-sight:${id}`, target.pos.clone(), sightRing(source, tileWidth))]
        : createRouteOverlay(id, source, tileWidth, tileHeight, missedStopsOf(scene, mapResource, target, id))
    for (const actor of actors) scene.add(actor)
    pool.set(id, { actors, target, drawnFrom: source })
  }
}

/** Take everything out of the pool, for a map that changed under it. */
export function clearRouteOverlays(pool: Map<string, RouteOverlayEntry>): void {
  for (const entry of pool.values()) dropEntry(entry)
  pool.clear()
}

/** Leave the pool holding the way of `preview` and nothing else; an unchanged way keeps its pieces. */
export function refreshWalkOverlay(
  scene: Scene,
  pool: Map<string, RouteOverlayEntry>,
  mapResource: MapResource,
  preview: WalkPreview,
): void {
  showWalk(scene, pool, mapResource, previewedWalk(scene, mapResource, preview))
}

/** Leave the pool holding `walk` and nothing else. */
export function showWalk(
  scene: Scene,
  pool: Map<string, RouteOverlayEntry>,
  mapResource: MapResource,
  walk: { walker: Actor | null; walkerId: string; path: WalkPath } | null,
  isDrawing = false,
): void {
  const key = walk ? `walk:${walk.walkerId}` : null
  // A way without a step shows only while it is drawn.
  const drawnFrom = walk ? JSON.stringify([walk.path, isDrawing]) : ''
  for (const [id, entry] of pool) {
    if (id !== key || entry.drawnFrom !== drawnFrom || entry.target !== walk?.walker) {
      dropEntry(entry)
      pool.delete(id)
    }
  }
  if (!walk || !key || pool.has(key)) return
  const data = mapResource.mapData
  if (!data) return
  const actors = createWalkOverlay(walk.walkerId, walk.path, data.tileWidth, data.tileHeight, isDrawing)
  for (const actor of actors) scene.add(actor)
  pool.set(key, { actors, target: walk.walker, drawnFrom })
}

/**
 * Whether any pooled patrol no longer matches its person — a cheap
 * identity check, so the system can poll it every tick without
 * allocating and only rebuild when the route actually changed.
 */
export function routeOverlaysStale(pool: ReadonlyMap<string, RouteOverlayEntry>): boolean {
  for (const entry of pool.values()) {
    if (patrolStale(entry)) return true
  }
  return false
}
