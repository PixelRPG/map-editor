import type { Scene } from 'excalibur'
import { SaveSessionComponent } from '../components/save-session.component.ts'
import { SessionState } from '../utils/session-state.ts'
import { shownMapOf } from './scene-life.ts'

/**
 * What saving remembers of the whole run `scene` belongs to: how long it has
 * been played, its saves, and whether there is something new. One for all maps
 * of the run. What holds a save up on one map is in the component of that map.
 */
export function saveSessionOfRun(scene: Scene): SaveSessionComponent | null {
  return SessionState.get(shownMapOf(scene), SaveSessionComponent)
}
