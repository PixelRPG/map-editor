import type { Actor } from 'excalibur'
import { CompanionComponent } from '../components/companion.component.ts'
import { DepthSortComponent } from '../components/depth-sort.component.ts'
import { SpriteRefComponent } from '../components/sprite-ref.component.ts'
import type { LayerPlane } from '../types/data/LayerData.ts'
import { depthZ, isDepthSorted } from './depth-sort.ts'

/**
 * Set an actor's z for the plane it lives on, and mark it for
 * `DepthSortSystem` when that plane sorts. The one entry point for
 * spawn, the hero's spawn and a layer's plane change, so they cannot
 * disagree about the formula. The `visual` component's `depth` override
 * (read off `SpriteRefComponent`) wins over the sort. The foot is the bottom
 * edge of the actor's PICTURE: `footOffset` (distance from the position to it)
 * defaults to half the actor's box, which is the picture for a placement; the
 * hero's box is shrunk to his foot collider, so he passes his sprite height / 2.
 */
export function applyActorDepth(
  actor: Actor,
  plane: LayerPlane,
  mapHeight: number,
  elevation = 0,
  footOffset?: number,
): void {
  // A friend who comes along is on no layer of the map it visits.
  if (actor.has(CompanionComponent) && plane !== 'hero') {
    applyActorDepth(actor, 'hero', mapHeight, 0, footOffset)
    return
  }
  // A thing pinned behind / in front is flat like an off-plane one: no
  // marker, so `DepthSortSystem` never revisits it.
  const depth = actor.get(SpriteRefComponent)?.depth ?? 'sorted'
  if (!isDepthSorted(plane) || depth !== 'sorted') {
    // Forced: a state that switches a thing to `in-front` must see the marker gone now.
    if (actor.has(DepthSortComponent)) actor.removeComponent(DepthSortComponent, true)
    actor.z = depthZ({ plane, footY: 0, mapHeightPx: mapHeight, elevation, depth })
    return
  }
  const existing = actor.get(DepthSortComponent)
  // On one tile with the hero a friend is behind them.
  const foot = (footOffset ?? actor.height / 2) - (actor.has(CompanionComponent) ? 0.5 : 0)
  // A swapped picture can change where the foot is.
  if (existing && footOffset !== undefined) existing.footOffset = foot
  const sort = existing ?? new DepthSortComponent(foot, actor.pos.y, elevation)
  if (!existing) actor.addComponent(sort)
  sort.lastY = actor.pos.y
  actor.z = depthZ({ plane, footY: actor.pos.y + sort.footOffset, mapHeightPx: mapHeight, elevation })
}
