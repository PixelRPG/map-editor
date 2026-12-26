import type { Actor, Scene } from 'excalibur'
import type { MapData } from '../types/data/MapData.ts'
import { actorFoot, type TileCoord } from './actor-tile.ts'
import { mapPixelRect } from './map-bounds.ts'
import { type PlayView, readPlayView } from './play-camera.ts'

/** So far past the edge of what is seen counts as unseen, in tiles: a tall picture reaches over its tile. */
const MARGIN_TILES = 1
/** So far from a hero is not near, where the whole place is always seen, in tiles. */
const AWAY_TILES = 5

/**
 * Whether somebody can appear on that tile without a hero having them before
 * their nose: it is off the screen. A place that never leaves the screen (a
 * small map) will do as soon as every hero is some tiles away.
 */
export function isUnseenPlace(scene: Scene, map: MapData, heroes: readonly Actor[], tile: TileCoord): boolean {
  const { tileWidth, tileHeight } = map
  const at = { x: (tile.tileX + 0.5) * tileWidth, y: (tile.tileY + 0.5) * tileHeight }
  const isAway = heroes.every((hero) => {
    const feet = actorFoot(hero)
    return Math.max(Math.abs(feet.x - at.x) / tileWidth, Math.abs(feet.y - at.y) / tileHeight) >= AWAY_TILES - 0.5
  })
  const view = viewOf(scene)
  if (!view) return isAway
  const { left, top, width, height } = mapPixelRect(map)
  const [halfX, halfY] = [view.width / 2 + MARGIN_TILES * tileWidth, view.height / 2 + MARGIN_TILES * tileHeight]
  // The view stops at the edges of the map: from the far one it is as wide as it is.
  const canLeave =
    2 * halfX < Math.max(at.x - left, left + width - at.x) || 2 * halfY < Math.max(at.y - top, top + height - at.y)
  if (!canLeave) return isAway
  const middle = { x: scene.camera.x - view.offsetX, y: scene.camera.y - view.offsetY }
  return Math.abs(at.x - middle.x) > halfX || Math.abs(at.y - middle.y) > halfY
}

/** `null` where nothing is drawn (a scene without an engine). */
function viewOf(scene: Scene): PlayView | null {
  if (!scene.engine?.drawWidth) return null
  return readPlayView(scene, scene.engine, { width: 0, height: 0, offsetX: 0, offsetY: 0 })
}
