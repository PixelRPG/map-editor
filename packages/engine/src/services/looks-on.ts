import type { Scene } from 'excalibur'
import { LooksOnComponent } from '../components/looks-on.component.ts'
import { SessionState } from '../utils/session-state.ts'

/** Whether `scene` only shows a run that another device leads: nothing is decided here and nothing written into the record. */
export function looksOn(scene: Scene): boolean {
  return SessionState.get(scene, LooksOnComponent) !== null
}
