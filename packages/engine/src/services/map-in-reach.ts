import type { Scene } from 'excalibur'
import type { MapData } from '../types/data/index.ts'
import { mapPixelRect } from './map-bounds.ts'
import { isRuntimeModeActive } from './runtime-mode.ts'
import type { Point2 } from './tile-geometry.ts'
import { uncoveredView, type ViewportInset } from './viewport-inset.ts'

/** This share of what one sees lies on each side of the middle the map has to reach into. */
const SIDE = 1 / 3

/**
 * How far to move the camera so that the map still reaches into the middle
 * third of `view`: whoever pushes it away keeps enough of it to see and to pull
 * it back by, clear of the buttons along the edges. Nothing while it does.
 */
export function backIntoReach(
  map: { left: number; top: number; width: number; height: number },
  view: { left: number; top: number; width: number; height: number },
): Point2 {
  const along = (start: number, size: number, from: number, room: number): number =>
    Math.max(0, start - (from + room * (1 - SIDE))) + Math.min(0, start + size - (from + room * SIDE))
  return {
    x: along(map.left, map.width, view.left, view.width),
    y: along(map.top, map.height, view.top, view.height),
  }
}

/**
 * Keep the map of `scene` where one can see it while it is edited, whatever
 * moved the camera or changed the window, the chrome or the map. Runs before each frame
 * is drawn, so there is no way past it. A run has a camera of its own.
 */
export function keepMapInReach(scene: Scene, mapData: MapData, inset: ViewportInset): void {
  const { resolution } = scene.engine.screen
  if (isRuntimeModeActive(scene) || resolution.width <= 0 || resolution.height <= 0) return
  const { camera } = scene
  const view = uncoveredView({ pos: camera.pos, zoom: camera.zoom, resolution, inset })
  // Where the chrome covers all of a very low window, nobody looks at the map.
  if (view.height <= 0) return
  const { x, y } = backIntoReach(mapPixelRect(mapData), view)
  if (x) camera.x += x
  if (y) camera.y += y
}
