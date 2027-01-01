import type { TileMap, Vector } from 'excalibur'
import { ActiveLayerComponent, ActiveToolComponent, type EditorTool, MapEditorComponent } from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { DEFAULT_LAYER_PLANE } from '../types/data/LayerData.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { SessionState } from '../utils/session-state.ts'
import { type MapBounds, nearestInBounds } from './map-bounds.ts'
import { layerById } from './map-lookup.ts'
import type { TilePoint } from './map-piece.ts'
import { worldUnder } from './play-camera.ts'
import { isTileOutsideMap, resolveMapBounds } from './tile-edit-target.ts'
import { worldToTile } from './tile-geometry.ts'
import { getHostInset } from './ui-inset.ts'

/** A tile of the map a tool can work on: its place, and the tilemap that draws the layer the tools are on. */
export interface TileHit {
  readonly tileMap: TileMap
  readonly coords: TilePoint
  readonly editor: MapEditorComponent
  /** Where on it a pointer is, in px of the world. */
  readonly point?: TilePoint
}

export function activeTool(scene: MapScene): EditorTool {
  return SessionState.get(scene, ActiveToolComponent)?.tool ?? 'select'
}

/** The layer the tools work on: the chosen one, or the first where none has been chosen yet. */
export function activeLayerId(scene: MapScene): string {
  const chosen = SessionState.get(scene, ActiveLayerComponent)?.layerId
  return chosen || (scene.mapResource?.getFirstLayerId?.() ?? EDITOR_CONSTANTS.DEFAULT_LAYER_NAME)
}

/**
 * The tilemap of the plane {@link activeLayerId} is on. Asked anew each time: a
 * change of the map's size replaces them all, and a scene may be there before
 * its tilemaps are.
 */
export function activeTileMap(scene: MapScene): TileMap | null {
  const plane = layerById(scene.mapResource?.mapData, activeLayerId(scene))?.plane ?? DEFAULT_LAYER_PLANE
  return scene.mapResource?.getTileMapForPlane(plane) ?? null
}

export function tileHitAt(scene: MapScene, { x, y }: TilePoint): TileHit | null {
  const tileMap = activeTileMap(scene)
  const editor = tileMap?.get(MapEditorComponent)
  return tileMap && editor && tileMap.getTile(x, y) ? { tileMap, coords: { x, y }, editor } : null
}

/** The tile under a point of the canvas; `null` beside the map. */
export function tileUnder(scene: MapScene, screenPos: Vector): TileHit | null {
  const world = scene.engine ? worldUnder(scene, screenPos) : null
  const at = world && tileAtWorld(scene, world)
  const hit = at && tileHitAt(scene, at)
  return hit && { ...hit, point: world }
}

/** The tile at a point of the world; `null` beside the map. */
export function tileAtWorld(scene: MapScene, world: TilePoint): TilePoint | null {
  const at = placeInTiles(scene, world)
  return at && !isTileOutsideMap(at.bounds, at.x, at.y) ? { x: at.x, y: at.y } : null
}

/** The tile of the map nearest to a point of the canvas: a frame ends at the edge and does not stop there. */
export function nearestTile(scene: MapScene, screenPos: Vector): TilePoint | null {
  const world = worldUnder(scene, screenPos)
  const at = world && placeInTiles(scene, world)
  return at && nearestInBounds(at.bounds, at.x, at.y)
}

/** The nearest point of the canvas the host does not draw over: what is pulled under a toolbar nobody sees. */
export function inSight(scene: MapScene | undefined, { x, y }: TilePoint): TilePoint {
  if (!scene?.engine) return { x, y }
  const { top, right, bottom, left } = getHostInset(scene.engine)
  const { width, height } = scene.engine.screen.resolution
  const within = (value: number, low: number, high: number) => Math.max(low, Math.min(value, Math.max(low, high - 1)))
  return { x: within(x, left, width - right), y: within(y, top, height - bottom) }
}

/** A point of the world in tiles, also beside the map, and how far the map goes. */
function placeInTiles(scene: MapScene, world: TilePoint): (TilePoint & { bounds: MapBounds }) | null {
  const tileMap = activeTileMap(scene)
  if (!tileMap) return null
  const { pos, tileWidth, tileHeight } = tileMap
  const at = worldToTile(world.x - pos.x, world.y - pos.y, tileWidth, tileHeight)
  return { ...at, bounds: resolveMapBounds(scene.mapResource?.mapData, tileMap) }
}
