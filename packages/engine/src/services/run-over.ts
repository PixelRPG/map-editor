import type { Scene } from 'excalibur'
import { GameOverStateComponent } from '../components/game-over-state.component.ts'
import { PausedComponent } from '../components/paused.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { SessionState } from '../utils/session-state.ts'
import { closeMenu } from './menu-state.ts'

/** So long the player sees what happened, and a press that was meant for the game goes nowhere. */
export const RUN_OVER_QUIET_MS = 700

/** Whether the run is over because its story is, and not by a defeat. */
export function hasStoryEnded(scene: Scene): boolean {
  return Boolean(SessionState.get(scene, GameOverStateComponent)?.ending)
}

/** Let the world of an ended run stand still, whoever had paused it: from here nobody can go on with it. */
export function holdEndedRun(scene: Scene): void {
  closeMenu(scene)
  SessionState.set(scene, new PausedComponent(false))
}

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
