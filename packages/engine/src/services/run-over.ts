import type { Scene } from 'excalibur'
import { GameOverStateComponent } from '../components/game-over-state.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { SessionState } from '../utils/session-state.ts'

/**
 * Call `end` when nobody plays the run of `scene` any further: it was stopped
 * or begun anew, or the game is over. For what must not be left open then.
 */
export function whenRunIsOver(scene: Scene, end: () => void): () => void {
  const releases = [
    SessionState.subscribe(scene, RuntimeModeComponent, (mode) => {
      if (!mode) end()
    }),
    SessionState.subscribe(scene, GameOverStateComponent, (over) => {
      if (over) end()
    }),
  ]
  return () => {
    for (const release of releases) release()
  }
}
