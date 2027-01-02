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
 * Combat measures between the same points.
 *
 * Only a hero, and a friend who walks behind them, has a foot offset. A placed thing stands on the middle of its
 * tile whatever the height of its picture, so there its position IS its foot. The picture of a person or an enemy
 * who is taller than a tile hangs by its feet then ({@link figureAnchorY}), so they stand on the same line as a hero.
 */

import type { Actor, Entity } from 'excalibur'
import { CompanionComponent } from '../components/companion.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { Facing } from '../types/data/index.ts'

/** Height of the foot collider, in px. */
export const FOOT_COLLIDER_HEIGHT = 8

/** How far below the actor's centre the foot collider's centre sits, for a sprite `actorHeight` tall. */
export function footOffsetY(actorHeight: number): number {
  return actorHeight / 2 - FOOT_COLLIDER_HEIGHT / 2
}

/**
 * Where on its picture a placed figure `height` px tall is held, 0 at the top and 1 at the bottom. One no taller than
 * a tile fills its tile and is held by the middle, as every other thing is.
 */
export function figureAnchorY(height: number, tileHeight: number): number {
  return height > tileHeight ? 0.5 + footOffsetY(height) / height : 0.5
}

/** How far below its centre `entity` stands: the foot offset of the hero or of a friend who comes along, 0 for a placed thing. */
export function actorFootOffset(entity: Entity): number {
  return entity.get(PlayerActorComponent)?.footOffsetY ?? entity.get(CompanionComponent)?.footOffsetY ?? 0
}

/** A point in world pixels; pass one in to read a foot without allocating. */
export interface FootPoint {
  x: number
  y: number
}

/** The point `actor` stands on. */
export function actorFoot(actor: Actor, out: FootPoint = { x: 0, y: 0 }): FootPoint {
  out.x = actor.pos.x
  out.y = actor.pos.y + actorFootOffset(actor)
  return out
}

/** A tile coordinate; pass one in to read a tile without allocating. */
export interface TileCoord {
  tileX: number
  tileY: number
}

/** A tile somebody stands on, and the way they look. */
export interface Stance extends TileCoord {
  readonly facing: Facing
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

/** The tile below a point of the map. */
export function tileOfPoint({ mapData }: Pick<MapResource, 'mapData'>, { x, y }: FootPoint): TileCoord {
  return actorTile(x, y, 0, mapData.tileWidth, mapData.tileHeight)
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
