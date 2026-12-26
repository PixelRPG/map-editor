import { Color, Vector } from 'excalibur'
import type { Command } from '../commands/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { type FlashCell, type FlashGrid, flashTiles } from './edit-flash.ts'
import { findTileMapForLayer } from './tile-paint.service.ts'
import { type Point2, tileToWorldCenter } from './tile-geometry.ts'
import { insetCameraTarget, type ViewportInset } from './viewport-inset.ts'

/** Shows where an undo or redo landed: a flash, and a camera pan if that is off screen. */

const COLOUR = '#f5c211'
const PAN_MS = 300

/** What the camera sees of the map, without the part a bottom sheet covers. */
export interface CameraView {
  pos: Point2
  zoom: number
  resolution: { width: number; height: number }
  inset: ViewportInset
}

/**
 * Where to pan so that one of `cells` is in view, or `null` when one already is.
 * The target is a touched cell (the one nearest their middle), not the middle
 * itself, which scattered cells can leave empty.
 */
export function revealTarget(grid: FlashGrid, cells: readonly FlashCell[], view: CameraView): Point2 | null {
  if (cells.length === 0) return null
  const centres = cells.map((c) => tileToWorldCenter(grid.pos, grid.tileWidth, grid.tileHeight, c.tileX, c.tileY))
  const halfW = view.resolution.width / view.zoom / 2
  const halfH = (view.resolution.height - view.inset.bottom - view.inset.top) / view.zoom / 2
  const midY = view.pos.y - (view.inset.bottom - view.inset.top) / (2 * view.zoom)
  if (centres.some((c) => Math.abs(c.x - view.pos.x) <= halfW && Math.abs(c.y - midY) <= halfH)) return null
  const x = centres.reduce((sum, c) => sum + c.x, 0) / centres.length
  const y = centres.reduce((sum, c) => sum + c.y, 0) / centres.length
  const distance = (c: Point2) => (c.x - x) ** 2 + (c.y - y) ** 2
  const nearest = centres.reduce((best, c) => (distance(c) < distance(best) ? c : best))
  return insetCameraTarget(nearest, view.inset, view.zoom)
}

/**
 * Point at the tiles `command` touched. A command without a footprint does
 * nothing. With `reducedMotion` there is no flash and the camera jumps.
 */
export function revealEdit(
  scene: MapScene,
  command: Command,
  view: { resolution: CameraView['resolution']; inset: ViewportInset; reducedMotion: boolean },
): void {
  const footprint = command.footprint?.()
  if (!footprint) return
  const target = findTileMapForLayer(scene, footprint.layerId)
  if (!target) return
  if (!view.reducedMotion) flashTiles(scene, target.tileMap, footprint.tiles, Color.fromHex(COLOUR), false)
  const { camera } = scene
  const to = revealTarget(target.tileMap, footprint.tiles, { ...view, pos: camera.pos, zoom: camera.zoom })
  if (!to) return
  const pos = new Vector(to.x, to.y)
  if (view.reducedMotion) camera.pos = pos
  // Rejected while the camera follows an actor; then it stays there.
  else camera.move(pos, PAN_MS).catch(() => {})
}
