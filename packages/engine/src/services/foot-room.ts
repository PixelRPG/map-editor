import { CircleCollider, type Collider, PolygonCollider, type Tile } from 'excalibur'
import type { MapResource } from '../resource/MapResource.ts'
import { LAYER_PLANES } from '../types/data/LayerData.ts'
import type { TileCoord } from './actor-tile.ts'
import type { FootBox } from './round-corner.ts'
import { isOnMap } from './tile-entry.ts'

/** What touches by less does not count: a hero who stands at a wall may be a hair inside it. */
const TOUCH_PX = 0.05

/** Whether nothing blocks on the map where that box is. During a run: walls are as they were built for it. */
export function isRoomFor(map: MapResource, box: FootBox): boolean {
  return tilesUnder(map, box).every((at) => isRoomOn(map, at, box))
}

/** The tiles that keep that box from being there; empty where there is room. */
export function tilesInTheWay(map: MapResource, box: FootBox): TileCoord[] {
  return tilesUnder(map, box).filter((at) => !isRoomOn(map, at, box))
}

function isRoomOn(map: MapResource, { tileX, tileY }: TileCoord, box: FootBox): boolean {
  return (
    isOnMap(map, tileX, tileY) &&
    LAYER_PLANES.every((plane) => {
      const tile = map.getTileMapForPlane(plane)?.getTile(tileX, tileY)
      return !tile?.isSolid || !blocks(tile, box)
    })
  )
}

/** The tiles that box is on. */
export function tilesUnder({ mapData }: MapResource, { x, y, halfX, halfY }: FootBox): TileCoord[] {
  const span = (middle: number, half: number, size: number) => {
    const first = Math.floor((middle - half + TOUCH_PX) / size)
    const last = Math.ceil((middle + half - TOUCH_PX) / size)
    return Array.from({ length: Math.max(1, last - first) }, (_, i) => first + i)
  }
  const rows = span(y, halfY, mapData.tileHeight)
  return span(x, halfX, mapData.tileWidth).flatMap((tileX) => rows.map((tileY) => ({ tileX, tileY })))
}

/** A solid tile without shapes of its own blocks as a whole. */
function blocks(tile: Tile, box: FootBox): boolean {
  const shapes = tile.getColliders()
  return shapes.length === 0 || shapes.some((shape) => overlaps(shape, box))
}

function overlaps(shape: Collider, { x, y, halfX, halfY }: FootBox): boolean {
  const [halfWidth, halfHeight] = [halfX - TOUCH_PX, halfY - TOUCH_PX]
  const { left, right, top, bottom } = shape.bounds
  if (left >= x + halfWidth || right <= x - halfWidth || top >= y + halfHeight || bottom <= y - halfHeight) return false
  if (shape instanceof CircleCollider) {
    const { center, radius } = shape
    return Math.hypot(outside(center.x - x, halfWidth), outside(center.y - y, halfHeight)) < radius
  }
  if (!(shape instanceof PolygonCollider)) return true
  // The box lies apart if one side of the shape has all of it on the other side.
  const points = shape.getTransformedPoints()
  const mean = (axis: 'x' | 'y') => points.reduce((sum, point) => sum + point[axis], 0) / points.length
  const middle = { x: mean('x'), y: mean('y') }
  return points.every((from, i) => {
    const to = points[(i + 1) % points.length]
    const [normalX, normalY] = [to.y - from.y, from.x - to.x]
    const inward = Math.sign((middle.x - from.x) * normalX + (middle.y - from.y) * normalY)
    const reach = Math.abs(normalX) * halfWidth + Math.abs(normalY) * halfHeight
    return inward * ((x - from.x) * normalX + (y - from.y) * normalY) > -reach
  })
}

const outside = (distance: number, half: number) => Math.max(0, Math.abs(distance) - half)
