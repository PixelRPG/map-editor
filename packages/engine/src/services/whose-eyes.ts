import type { Scene } from 'excalibur'
import { LooksOnComponent } from '../components/looks-on.component.ts'
import { SessionState } from '../utils/session-state.ts'

/**
 * Two questions that have one answer as long as a run is led and played at the
 * same device, and two where somebody only looks on.
 *
 * The id a system was built with is that of whoever sits here. On a device that looks on it may
 * be the same word as the leader's own, because every device calls its first
 * player the same, so it must not be taken for one of the heroes there.
 */

/**
 * Whose hero the picture follows: camera, hearts, purse, news, mood and music.
 * `null` = nobody's yet.
 */
export function whoseEyes(scene: Scene, localPlayerId: string): string | null {
  const looking = SessionState.get(scene, LooksOnComponent)
  return looking ? (looking.plays ?? looking.watches) : localPlayerId
}

/** Whom the hands at this device play. `null` = nobody: whoever is here only watches. */
export function whoPlaysHere(scene: Scene, localPlayerId: string): string | null {
  const looking = SessionState.get(scene, LooksOnComponent)
  return looking ? looking.plays : localPlayerId
}

/** Whether nobody at this device plays, so that it needs no hints and no buttons. */
export function onlyWatches(scene: Scene): boolean {
  return SessionState.get(scene, LooksOnComponent)?.plays === null
}
