import type { Actor, Entity, Scene } from 'excalibur'
import type { MapResource } from '../resource/MapResource.ts'
import { actionTargets } from './action-target.ts'
import { isLiftable } from './action-word.ts'
import type { Stance, TileCoord } from './actor-tile.ts'
import { carriedBy } from './carrying.ts'
import { standingOf } from './heroes.ts'
import { openWaterAt } from './open-water.ts'
import { liftedByOther } from './other-button.ts'
import { type GroundFor, groundFor, placeFor } from './set-down.ts'
import { type ThrowGoal, throwGoal } from './throw-way.ts'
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

/** What becomes of a thing by a press: somebody has it over the head then, or has it there no more. */
export type PressedLoad =
  | { readonly does: 'lift'; readonly thing: Actor }
  | { readonly does: 'throw'; readonly thing: Actor; readonly goal: ThrowGoal }
  | { readonly does: 'put-down'; readonly thing: Actor; readonly place: TileCoord }

/**
 * What the action button lifts, throws or puts down; `null` = nothing. Whoever leads does this, and the device of
 * whoever presses shows it before the leader has heard of it.
 *
 * What the press uses ({@link pressTargets}) goes first: then what is over the head stays there. Else it is
 * thrown, and put down where there is no room for that.
 */
export function loadByAction(
  scene: Scene,
  map: MapResource,
  all: readonly Entity[],
  stance: Stance,
  carried: Actor | null,
): PressedLoad | null {
  const uses = pressTargets(scene, map, all, stance, carried)
  if (!carried) {
    const thing = uses.find(isLiftable) as Actor | undefined
    return thing ? { does: 'lift', thing } : null
  }
  if (uses.length > 0) return null
  const ground = groundFor(scene, map, carried)
  const goal = throwGoal(ground, stance)
  return goal ? { does: 'throw', thing: carried, goal } : putsDown(ground, carried, stance)
}

/** The same for the other button: it puts down gently, or lifts what the action button only reads out. */
export function loadByOther(scene: Scene, map: MapResource, hero: Actor): PressedLoad | null {
  const carried = carriedBy(hero)
  if (carried) return putsDown(groundFor(scene, map, carried), carried, standingOf(hero))
  const thing = liftedByOther(scene, map, hero)
  return thing && { does: 'lift', thing }
}

function putsDown(ground: GroundFor, thing: Actor, stance: Stance): PressedLoad | null {
  const place = placeFor(ground, stance)
  return place && { does: 'put-down', thing, place }
}

/** Whether it falls into water in a wall on the very next tile, and nobody solid and no lid is there. */
function isThrownIn(scene: Scene, map: MapResource, stance: Stance, carried: Entity): boolean {
  const ahead = adjacentTile(stance.tileX, stance.tileY, stance.facing)
  if (openWaterAt(scene, map, ahead) !== 'walled') return false
  return throwGoal(groundFor(scene, map, carried), stance, { most: 1 })?.aim?.into !== undefined
}
