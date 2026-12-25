import type { Entity } from 'excalibur'
import { CompanionComponent } from '../components/companion.component.ts'
import { HostileComponent } from '../components/hostile.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { TriggerComponent } from '../components/trigger.component.ts'
import { TriggerFiredComponent } from '../components/trigger-fired.component.ts'
import type { Facing } from '../types/data/index.ts'

/** The tile next to (tileX, tileY) in the given direction: the one the action button reaches. */
export function adjacentTile(tileX: number, tileY: number, facing: Facing): { tileX: number; tileY: number } {
  switch (facing) {
    case 'up':
      return { tileX, tileY: tileY - 1 }
    case 'down':
      return { tileX, tileY: tileY + 1 }
    case 'left':
      return { tileX: tileX - 1, tileY }
    case 'right':
      return { tileX: tileX + 1, tileY }
  }
}

/**
 * The trigger of `entity` if it would fire on this tile for this reason, else
 * `null`. A spent `once` never does. A friend who comes along can be talked to
 * and nothing else: the hero steps onto it each time they turn back. An enemy
 * that chases the hero is not talked to: the button means the sword there. One
 * that stands or walks a round still is.
 */
export function triggerAt(
  entity: Entity,
  tileX: number,
  tileY: number,
  on: TriggerComponent['on'],
): TriggerComponent | null {
  const at = entity.get(TileTransformComponent)
  if (at?.tileX !== tileX || at.tileY !== tileY) return null
  if (on !== 'action-button' && entity.has(CompanionComponent)) return null
  if (on === 'action-button' && entity.get(HostileComponent)?.behaviour === 'chase') return null
  const trigger = entity.get(TriggerComponent)
  if (trigger?.on !== on || (trigger.once && entity.has(TriggerFiredComponent))) return null
  return trigger
}
