import type { Scene } from 'excalibur'

import type { MapScene } from '../scenes/map.scene.ts'
import { getCoveredAreas } from '../services/covered-areas.ts'
import { EdgeZones, freeRoom, type Room, scrollBy } from '../services/edge-speed.ts'
import { mapPixelRect, type PixelRect } from '../services/map-bounds.ts'
import type { PieceArea } from '../services/map-piece.ts'
import type { Point2 } from '../services/tile-geometry.ts'
import { getHostInset } from '../services/ui-inset.ts'
import { scrollAlong } from '../services/viewport-inset.ts'

/**
 * Moves the view along with a thing or a house that is held near its edge.
 * Lives in `TileEditorSystem` for one gesture, like what is held.
 */
export class ViewAtEdge {
  private held: { at: Point2; readonly zones: EdgeZones; view: string } | null = null

  /** Somebody takes something up there, in pixels of the canvas. */
  begin(scene: Scene, { x, y }: Point2): void {
    this.held = { at: { x, y }, zones: new EdgeZones({ x, y }, roomOf(scene)), view: viewOf(scene) }
  }

  reach({ x, y }: Point2): void {
    if (this.held) this.held.at = { x, y }
  }

  end(): void {
    this.held = null
  }

  /** One frame more: where the pointer is, if another part of the map is below it now, whoever moved the view. */
  goOn(scene: MapScene, elapsedMs: number): Point2 | null {
    const { held } = this
    if (!held) return null
    const before = held.view
    held.view = viewOf(scene)
    const room = roomOf(scene)
    const speed = held.zones.speed(held.at, room)
    const map = scene.mapResource?.mapData
    if (map && (speed.x || speed.y)) {
      moveBy(scene, scrollBy(speed, elapsedMs, scene.camera.zoom, mapPixelRect(map), seenIn(scene, room)))
    }
    // Whoever else moved it may have done so after the systems of the last frame.
    return viewOf(scene) === before ? null : held.at
  }

  /** The keys go by tiles: a house they hold is in sight as a whole, where there is room for it. */
  show(scene: MapScene, { x, y, columns, rows }: PieceArea): void {
    const map = scene.mapResource?.mapData
    if (!map) return
    const { tileWidth, tileHeight } = map
    const box = mapPixelRect({ columns, rows, origin: { x, y }, tileWidth, tileHeight })
    const seen = seenIn(scene, roomOf(scene))
    const by = scrollAlong(box, seen)
    moveBy(scene, { x: box.width > seen.width ? 0 : by.x, y: box.height > seen.height ? 0 : by.y })
  }
}

const viewOf = ({ camera: { x, y, zoom } }: Scene) => `${x} ${y} ${zoom}`

const roomOf = ({ engine }: Scene): Room =>
  freeRoom(engine.screen.resolution, getHostInset(engine), getCoveredAreas(engine))

/** What one sees of the map in `room`, in pixels of the map. */
function seenIn({ camera: { x, y, zoom }, engine }: Scene, room: Room): PixelRect {
  const { width, height } = engine.screen.resolution
  return {
    left: x + (room.left - width / 2) / zoom,
    top: y + (room.top - height / 2) / zoom,
    width: Math.max(0, room.right - room.left) / zoom,
    height: Math.max(0, room.bottom - room.top) / zoom,
  }
}

function moveBy({ camera }: Scene, { x, y }: Point2): void {
  if (!x && !y) return
  camera.x += x
  camera.y += y
  // Else it is told after the systems, and what is held would be a whole frame behind the view: on a slow phone a tile.
  camera.updateTransform(camera.pos)
}
