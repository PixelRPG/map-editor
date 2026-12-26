import type { Actor } from 'excalibur'
import { CompanionComponent } from '../components/companion.component.ts'
import { DepthSortComponent } from '../components/depth-sort.component.ts'
import { CollisionComponent } from '../components/collision.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import { SpriteRefComponent } from '../components/sprite-ref.component.ts'
import type { LayerPlane } from '../types/data/LayerData.ts'
import { depthZ, isDepthSorted } from './depth-sort.ts'
import { type DepthMap, isUnderTiles } from './tile-cover.ts'

/** On one spot with a thing of the layer above, whoever comes from below is behind it. */
const BELOW_PX = 0.25

/**
 * Set an actor's z for the plane it lives on, and mark it for
 * `DepthSortSystem` when that plane sorts. The one entry point for
 * spawn, the hero's spawn and a layer's plane change, so they cannot
 * disagree about the formula. The `visual` component's `depth` override
 * (read off `SpriteRefComponent`) wins over the sort. The foot is the bottom
 * edge of the actor's PICTURE: `footOffset` (distance from the position to it)
 * defaults to half the actor's box, which is the picture for a placement; the
 * hero's box is shrunk to his foot collider, so he passes his sprite height / 2.
 *
 * Whoever {@link standsUp} on a layer below the hero sorts with everybody at
 * hero height too, or the hero would be drawn over them from behind as well. Only
 * against the tiles there they stay below: see {@link placeByFoot}.
 */
export function applyActorDepth(
  actor: Actor,
  plane: LayerPlane,
  map: DepthMap,
  elevation = 0,
  footOffset?: number,
): void {
  // A friend who comes along is on no layer of the map it visits.
  if (actor.has(CompanionComponent) && plane !== 'hero') {
    applyActorDepth(actor, 'hero', map, 0, footOffset)
    return
  }
  // A thing pinned behind / in front is flat like an off-plane one: no
  // marker, so `DepthSortSystem` never revisits it.
  const depth = actor.get(SpriteRefComponent)?.depth ?? 'sorted'
  const isFromBelow = plane === 'ground' && standsUp(actor, map)
  if (!(isDepthSorted(plane) || isFromBelow) || depth !== 'sorted') {
    // Forced: a state that switches a thing to `in-front` must see the marker gone now.
    if (actor.has(DepthSortComponent)) actor.removeComponent(DepthSortComponent, true)
    actor.z = depthZ({ plane, footY: 0, map, elevation, depth })
    return
  }
  const existing = actor.get(DepthSortComponent)
  // On one tile with the hero a friend is behind them.
  const foot = (footOffset ?? actor.height / 2) - (actor.has(CompanionComponent) ? 0.5 : 0)
  // A swapped picture can change where the foot is.
  if (existing && footOffset !== undefined) existing.footOffset = foot
  const sort = existing ?? new DepthSortComponent(foot, actor.pos.y, elevation)
  if (!existing) actor.addComponent(sort)
  if (isFromBelow) {
    const { width, height } = pictureSize(actor)
    const left = -width * actor.graphics.anchor.x
    const top = -height * actor.graphics.anchor.y
    sort.fromBelow = { left, top, right: left + width, bottom: top + height, lastX: actor.pos.x }
  } else sort.fromBelow = undefined
  placeByFoot(actor, sort, map)
}

/**
 * Give an actor the z of the spot it is on. Whoever comes from a layer below
 * the hero keeps the z of that layer while a tile at hero height is drawn on
 * their picture: a counter must go on covering the one behind it. So nobody
 * ever changes sides with a tile, only with the people and things around.
 */
export function placeByFoot(actor: Actor, sort: DepthSortComponent, map: DepthMap): void {
  const { x, y } = actor.pos
  const { footOffset, elevation, fromBelow } = sort
  sort.lastY = y
  if (!fromBelow) {
    actor.z = depthZ({ plane: 'hero', footY: y + footOffset, map, elevation })
    return
  }
  fromBelow.lastX = x
  const box = {
    left: x + fromBelow.left,
    top: y + fromBelow.top,
    right: x + fromBelow.right,
    bottom: y + fromBelow.bottom,
  }
  const plane = map.cover && !isUnderTiles(map.cover, box) ? 'hero' : 'ground'
  const z = depthZ({ plane, footY: y + footOffset - BELOW_PX, map, elevation })
  if (actor.z !== z) actor.z = z
}

/**
 * Whether something on a layer below the hero has a behind and a front:
 * whoever walks, and what blocks the way and is higher than a tile. What the hero steps on
 * must stay under them, and behind a low thing they cannot get far enough to be hidden.
 */
function standsUp(actor: Actor, { cover }: DepthMap): boolean {
  if (!cover) return false
  if (actor.has(MovementComponent)) return true
  return actor.has(CollisionComponent) && pictureSize(actor).height > cover.tileHeight
}

function pictureSize(actor: Actor): { width: number; height: number } {
  return actor.graphics.current ?? actor
}
