/**
 * An actor's tile is where its FEET are.
 *
 * The hero's sprite is taller than a tile and its collider is a small box
 * at the bottom of it (`player.system.ts`), so the actor's centre sits a
 * row above the ground it stands on. Terrain collides with the foot box, so
 * everything that asks "which tile is this actor on" — walk-on triggers,
 * pickups, teleporters, footsteps, the save record, NPCs keeping their
 * distance — has to ask the same point the terrain asks. This module is the
 * only place that turns a position into a tile and a tile into a position.
 */

/** Height of the foot collider, in px. */
export const FOOT_COLLIDER_HEIGHT = 8

/** How far below the actor's centre the foot collider's centre sits, for a sprite `actorHeight` tall. */
export function footOffsetY(actorHeight: number): number {
  return actorHeight / 2 - FOOT_COLLIDER_HEIGHT / 2
}

/** A tile coordinate; pass one in to read a tile without allocating. */
export interface TileCoord {
  tileX: number
  tileY: number
}

/** The tile an actor at `(x, y)` with a foot collider `footOffset` px below its centre stands on. */
export function actorTile(
  x: number,
  y: number,
  footOffset: number,
  tileWidth: number,
  tileHeight: number,
  out: TileCoord = { tileX: 0, tileY: 0 },
): TileCoord {
  out.tileX = Math.floor(x / tileWidth)
  out.tileY = Math.floor((y + footOffset) / tileHeight)
  return out
}

/** Where an actor's centre goes so its feet land in the middle of tile `(tileX, tileY)`. */
export function actorSpawnPosition(
  tileX: number,
  tileY: number,
  footOffset: number,
  tileWidth: number,
  tileHeight: number,
): { x: number; y: number } {
  return { x: tileX * tileWidth + tileWidth / 2, y: tileY * tileHeight + tileHeight / 2 - footOffset }
}
