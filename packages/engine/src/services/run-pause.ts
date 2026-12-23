import type { Scene } from 'excalibur'
import { PausedComponent } from '../components/paused.component.ts'
import { SessionState } from '../utils/session-state.ts'
import { isRuntimeModeActive } from './runtime-mode.ts'

/** Whether the run on `scene` stands still. */
export function isRunPaused(scene: Scene): boolean {
  return SessionState.get(scene, PausedComponent) !== null
}

/** Let the run on `scene` stand still. `false` where there is no run, or it does already. */
export function pauseRun(scene: Scene): boolean {
  if (!isRuntimeModeActive(scene) || isRunPaused(scene)) return false
  SessionState.set(scene, new PausedComponent())
  return true
}

/** Let the run go on where it stood. `false` when the player had not paused it. */
export function resumeRun(scene: Scene): boolean {
  if (!SessionState.get(scene, PausedComponent)?.byPlayer) return false
  SessionState.unset(scene, PausedComponent)
  return true
}
