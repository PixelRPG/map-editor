import type { Entity, Scene } from 'excalibur'
import type { MapResource } from '../resource/MapResource.ts'
import { actionTargets, type Stance } from './action-target.ts'
import { openWaterAt } from './open-water.ts'
import { throwGoal } from './throw-way.ts'
import { adjacentTile } from './trigger-at.ts'

/**
 * What a press of the action button uses of `all` while somebody at `stance` has `carried` over the head, or
 * nothing (`actionTargets`). Right before a well or a fountain that is none of it: whoever comes with something
 * to throw in means that, and has to have a free hand for a wish.
 */
export function pressTargets(
  scene: Scene,
  map: MapResource | undefined,
  all: readonly Entity[],
  stance: Stance,
  carried: Entity | null | undefined,
): readonly Entity[] {
  if (carried && map && isThrownIn(scene, map, stance, carried)) return []
  return actionTargets(all, stance, map, Boolean(carried))
}

/** Whether it falls into water in a wall on the very next tile, and nobody solid and no lid is there. */
function isThrownIn(scene: Scene, map: MapResource, stance: Stance, carried: Entity): boolean {
  const ahead = adjacentTile(stance.tileX, stance.tileY, stance.facing)
  if (openWaterAt(scene, map, ahead) !== 'walled') return false
  return throwGoal(scene, map, carried, stance, { most: 1 })?.into !== undefined
}
