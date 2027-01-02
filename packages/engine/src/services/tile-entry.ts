import type { Entity } from 'excalibur'
import { HomeTileComponent } from '../components/home-tile.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { LAYER_PLANES } from '../types/data/LayerData.ts'
import type { FootPoint, TileCoord } from './actor-tile.ts'
import { isInBounds, mapLeft, mapPixelRect, mapTop } from './map-bounds.ts'
import { tilePropertiesAt } from './tile-surface.ts'

/** Whether tile `(x, y)` is on the map. */
export function isOnMap(mapResource: MapResource, x: number, y: number): boolean {
  const mapData = mapResource.mapData
  return !!mapData && isInBounds(mapData, x, y)
}

/** How many tiles `at` is past the ends of an axis `size` tiles long that begins at `start`; 0 on the map. */
function tilesOff(at: number, start: number, size: number): number {
  return Math.max(start - at, at - start - size + 1, 0)
}

/**
 * The edge of the map for whoever goes from tile to tile: a wall. Somebody who
 * is beside the map already (`from`; an old save, a thing placed there) may go
 * where it is no further off, so they can come in.
 */
export function isInsideEdge(mapResource: MapResource, x: number, y: number, from?: Readonly<TileCoord>): boolean {
  if (isOnMap(mapResource, x, y)) return true
  const map = mapResource.mapData
  if (!map || !from) return false
  return (
    tilesOff(x, mapLeft(map), map.columns) <= tilesOff(from.tileX, mapLeft(map), map.columns) &&
    tilesOff(y, mapTop(map), map.rows) <= tilesOff(from.tileY, mapTop(map), map.rows)
  )
}

/**
 * The same edge for the hero, who goes by pixels: take back what a step from
 * `from` to `to` went over it. `half` is half the box they stand on.
 */
export function holdInsideEdge(
  mapResource: MapResource,
  from: Readonly<FootPoint>,
  to: FootPoint,
  half: Readonly<FootPoint>,
): void {
  const map = mapResource.mapData
  if (!map) return
  const { left, top, width, height } = mapPixelRect(map)
  to.x = holdAxis(from.x, to.x, left + half.x, left + width - half.x)
  to.y = holdAxis(from.y, to.y, top + half.y, top + height - half.y)
}

function holdAxis(from: number, to: number, first: number, last: number): number {
  if (to < first) return Math.max(to, Math.min(from, first))
  if (to > last) return Math.min(to, Math.max(from, last))
  return to
}

/**
 * Whether an actor that walks from tile to tile may enter `(x, y)`: inside the edge of the map, and nothing solid there on any plane.
 * Only a hero `swims`, and a friend who comes along. For everyone else water that is a wall stays one, also while the run has it open.
 */
export function isTileOpen(
  mapResource: MapResource,
  x: number,
  y: number,
  swims = false,
  from?: Readonly<TileCoord>,
): boolean {
  if (!isInsideEdge(mapResource, x, y, from)) return false
  for (const plane of LAYER_PLANES) {
    const tile = mapResource.getTileMapForPlane(plane)?.getTile(x, y)
    if (!tile) continue
    if (tile.isSolid || tile.getColliders().length > 0) return false
    if (!swims && mapResource.needsSwimming(tile)) return false
  }
  return true
}

/**
 * Whether the ground at `(x, y)` is water in a game where the hero swims.
 * **Asks who goes somewhere**, not what a throw falls into (`openWaterAt`) or where something lies (`isDryGround`).
 *
 * Such water need not be a wall, so {@link isTileOpen} lets everybody in. Who
 * chooses their own way keeps out of it all the same ({@link keepsAshore}). A
 * round or a scene that was drawn over it is the author's word, and is walked.
 */
export function isWaterToSwim(mapResource: MapResource, x: number, y: number): boolean {
  return mapResource.isSwimming && tilePropertiesAt(mapResource, x, y).surface === 'water'
}

/** Whether `walker` has to stay out of water: not if it was placed in some, nor if it stands in some now. */
export function keepsAshore(mapResource: MapResource, walker: Entity): boolean {
  if (!mapResource.isSwimming) return false
  const home = walker.get(HomeTileComponent)
  const at = walker.get(TileTransformComponent)
  return ![home, at].some((tile) => tile && isWaterToSwim(mapResource, tile.tileX, tile.tileY))
}
