import type { MapResource } from '../resource/MapResource.ts'
import type { TileCoord } from './actor-tile.ts'
import { isRoomFor } from './foot-room.ts'
import type { FootBox } from './round-corner.ts'
import { around, type Way } from './walk-way.ts'

/**
 * The corners of a way to somebody at `goal`. Where it ends on the tile below
 * them, the hero stops at its lower edge: from its middle a hero reaches over
 * the face of somebody one tile high, and only one of the two could be seen.
 */
export function cornersToTalk(map: MapResource, feet: FootBox, way: Way, goal: Readonly<TileCoord>): Way['corners'] {
  const { corners, end, arrives } = way
  if (!arrives || end.tileX !== goal.tileX || end.tileY !== goal.tileY + 1) return corners
  const before = corners.slice(0, -1)
  const from = before.at(-1) ?? feet
  const place = { x: corners.at(-1)?.x ?? feet.x, y: (end.tileY + 1) * map.mapData.tileHeight - feet.halfY }
  return isRoomFor(map, around({ ...feet, ...from }, { ...feet, ...place })) ? [...before, place] : corners
}
