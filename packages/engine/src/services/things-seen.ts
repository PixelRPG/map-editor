import { Actor, type BoundingBox, type Entity, type Scene } from 'excalibur'
import { MovementComponent } from '../components/movement.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { SelectedPlacementsComponent } from '../components/selection.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { ObjectPlacement } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { isUnseenInPlay } from '../entity/placement-graphic.ts'
import { isWorldSeen, showsBeginning } from './as-it-begins.ts'
import { areObjectsVisible } from './editor-view.ts'
import { whose } from './hero-arrival.ts'
import { isLayerVisible } from './layer-visibility.ts'
import { placementById } from './map-lookup.ts'
import type { TilePoint } from './map-piece.ts'
import { pickTopmostPlacementAt } from './placement-picking.ts'
import { isWorldAlive } from './runtime-mode.ts'
import { isSeatedOverLine } from './seats.ts'
import { nameOfHero } from './whose-turn.ts'

/**
 * Which placed thing somebody means by a place on the map. Outside a run that is one that was placed
 * there, and so it is for whoever looks at the map as the game begins. In a world that is alive they mean
 * what they see: a body, where its picture is by now.
 */

/** A place on the map: a tile, and for a pointer where on it. */
export interface MapSpot {
  readonly coords: TilePoint
  /** In px of the world; the keys mean the middle of the tile. */
  readonly point?: TilePoint
  /** A finger is not as exact as a mouse. */
  readonly isByFinger?: boolean
}

/** So far beside somebody, in tiles, a finger still means them. */
const FINGER_MISSES_TILES = 0.5

/** What is at a spot of a world that is alive: a placed thing, or a hero, who is none of the map's. */
type Seen = { readonly thing: ObjectPlacement } | 'hero'

const isOn = ({ tileX, tileY }: { tileX: number; tileY: number }, { x, y }: TilePoint): boolean =>
  tileX === x && tileY === y

const selectedIn = (scene: Scene): readonly string[] =>
  SessionState.get(scene, SelectedPlacementsComponent)?.placementIds ?? []

/** How far `point` is from `box`; 0 on it. */
function distanceTo({ left, top, right, bottom }: BoundingBox, { x, y }: TilePoint): number {
  return Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom))
}

/** The topmost picture at `point`, else with `reach` the nearest of somebody who walks. */
function bodyAt(scene: Scene, point: TilePoint, reach = 0): Actor | null {
  let found: Actor | null = null
  let least = reach
  const isOfWorld = isWorldSeen(scene)
  for (const entity of scene.world.entities) {
    // What is off the screen is under no pointer: a large map has thousands of them, and this is asked with every move.
    if (!(entity instanceof Actor) || !entity.isActive || entity.isOffscreen || !entity.graphics.isVisible) continue
    if (!(isOfWorld && entity.has(PlacementIdComponent)) && !entity.has(PlayerComponent)) continue
    const { bounds } = entity.graphics
    // A hidden door, a start: there is nothing to see of it in a run.
    if (!(bounds.width > 0) || !(bounds.height > 0)) continue
    const distance = distanceTo(bounds, point)
    if (distance > least || (distance > 0 && !entity.has(MovementComponent))) continue
    if (found && distance === least && found.z > entity.z) continue
    found = entity
    least = distance
  }
  return found
}

function tileSizeOf({ mapResource }: MapScene): { width: number; height: number } {
  const { tileWidth, tileHeight } = mapResource.mapData
  return { width: tileWidth, height: tileHeight }
}

/** Whoever's picture is at `spot` of a world that is alive. */
export function bodySeenAt(scene: MapScene, { coords, point, isByFinger }: MapSpot): Actor | null {
  const { width, height } = tileSizeOf(scene)
  const at = point ?? { x: (coords.x + 0.5) * width, y: (coords.y + 0.5) * height }
  return bodyAt(scene, at, isByFinger ? FINGER_MISSES_TILES * width : 0)
}

function seenInRun(scene: MapScene, spot: MapSpot): Seen | null {
  const body = bodySeenAt(scene, spot)
  if (!body) return null
  if (body.has(PlayerComponent)) return 'hero'
  // One that somebody let fall or that was taken off the map has a body and no place of its own.
  const thing = placementById(scene.mapResource.mapData, body.get(PlacementIdComponent)?.id)
  return thing ? { thing } : null
}

/** Whether nobody ever sees it in the game, so that a run that is built in shows a sign for it. */
function hasSign({ entityLibrary }: MapScene, thing: ObjectPlacement): boolean {
  const definition = resolvePlacementDefinition(thing, entityLibrary)
  return definition !== null && isUnseenInPlay(definition)
}

/**
 * The thing one sees at `spot`, the topmost; outside a run the selected one where several lie on each other.
 * In a run a sign stands for what has no picture in the game. One that is elsewhere by now is there only while
 * it is selected: its outline is quiet, and a stroke goes over it.
 */
export function thingSeenAt(scene: MapScene, spot: MapSpot): ObjectPlacement | null {
  const { mapResource } = scene
  if (!mapResource || !areObjectsVisible(scene)) return null
  const homes = (mapResource.mapData?.objectPlacements ?? []).filter(
    (thing) => isOn(thing, spot.coords) && isLayerVisible(mapResource, thing.layerId),
  )
  const selected = homes.find(({ id }) => selectedIn(scene).includes(id)) ?? null
  if (!isWorldAlive(scene)) return selected ?? homes.at(-1) ?? null
  const seen = seenInRun(scene, spot)
  if (seen) return seen === 'hero' ? null : seen.thing
  return selected ?? homes.findLast((thing) => showsBeginning(scene) || hasSign(scene, thing)) ?? null
}

/** The thing a click to select means: the one that is seen there, else the topmost that was placed there. */
export function thingToSelectAt(scene: MapScene, spot: MapSpot): ObjectPlacement | null {
  const seen = isWorldAlive(scene) && areObjectsVisible(scene) ? seenInRun(scene, spot) : null
  if (seen) return seen === 'hero' ? null : seen.thing
  const { x, y } = spot.coords
  return pickTopmostPlacementAt(scene.mapResource?.mapData?.objectPlacements ?? [], x, y)
}

/** The friend whose hero is at `spot`, when they play at another device. */
export function friendSeenAt(scene: MapScene, spot: MapSpot): { playerId: string; name?: string } | null {
  const body = isWorldAlive(scene) ? bodySeenAt(scene, spot) : null
  if (!body?.has(PlayerComponent) || !isSeatedOverLine(scene.engine, whose(body))) return null
  const name = nameOfHero(scene, body)
  return { playerId: whose(body), ...(name && { name }) }
}

/** The body of a placed thing in the world as it is now; `null` where the run has none any more. */
export function bodyOfThing(scene: Scene, placementId: string): Actor | null {
  const body = scene.world.entities.find(
    (one) => one instanceof Actor && one.isActive && one.get(PlacementIdComponent)?.id === placementId,
  )
  return (body as Actor | undefined) ?? null
}

/** Whether a thing is on the tile it was placed on. */
export function isAtHome({ tileX, tileY }: ObjectPlacement, body: Entity | null | undefined): boolean {
  const at = body?.get(TileTransformComponent)
  return body != null && (!at || (at.tileX === tileX && at.tileY === tileY))
}
