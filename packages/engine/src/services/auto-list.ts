import type { Scene } from 'excalibur'
import { TriggerComponent } from '../components/trigger.component.ts'
import { VisitBegunComponent } from '../components/visit-begun.component.ts'
import { SessionState } from '../utils/session-state.ts'

/** Whether the map has a list that starts by itself and may not have begun on this visit yet. */
export function hasAutoListWaiting(scene: Scene): boolean {
  if (SessionState.get(scene, VisitBegunComponent)) return false
  return scene.world.entities.some((entity) => entity.get(TriggerComponent)?.on === 'auto')
}
