import type { Entity } from 'excalibur'
import { ActionRunComponent } from '../components/action-run.component.ts'

/** Whether an action list that holds the game up is running on one of `entities`. */
export function hasBlockingRun(entities: Iterable<Entity>): boolean {
  for (const entity of entities) if (entity.get(ActionRunComponent)?.blocking) return true
  return false
}
