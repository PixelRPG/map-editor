import type { Entity, Scene } from 'excalibur'
import type { MapResource } from '../resource/MapResource.ts'
import type { TileCoord } from './actor-tile.ts'
import { groundFor, type SetDownFrom } from './set-down.ts'
import { adjacentTile } from './trigger-at.ts'

/** So many tiles a thing flies at most. */
export const THROW_TILES = 3

/** Where a thrown thing lands, and how many tiles away that is. */
export interface ThrowGoal extends TileCoord {
  readonly steps: number
}

/** So long a thing is in the air over `steps` tiles. */
export function flightMs(steps: number): number {
  return 120 + 85 * steps
}

/**
 * Where `thing` lands when somebody at `from` throws it now; `null` = there is no room.
 *
 * It flies straight ahead and only over ground one can walk on, past heroes, and ends before the
 * first tile with anything else. So whoever threw it can walk the same way and lift it again.
 */
export function throwGoal(scene: Scene, map: MapResource, thing: Entity, from: SetDownFrom): ThrowGoal | null {
  const { isFree, isOpen } = groundFor(scene, map, thing)
  let goal: ThrowGoal | null = null
  let at: TileCoord = from
  for (let steps = 1; steps <= THROW_TILES; steps++) {
    at = adjacentTile(at.tileX, at.tileY, from.facing)
    if (!isOpen(at)) break
    if (isFree(at)) goal = { ...at, steps }
  }
  return goal
}
