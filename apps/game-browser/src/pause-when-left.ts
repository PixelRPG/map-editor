import type { Engine } from '@pixelrpg/engine'

/**
 * Pause a run when the player is no longer there: the page is hidden, or its
 * keys go to another window. Coming back does not end the pause, the player does.
 */
export function pauseWhenLeft(engine: Engine): void {
  window.addEventListener('blur', () => engine.pauseRun())
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) engine.pauseRun()
  })
}
