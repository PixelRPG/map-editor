import type { Scene } from 'excalibur'
import { AskStateComponent } from '../components/ask-state.component.ts'
import { ControlLockComponent } from '../components/control-lock.component.ts'
import { DialogueStateComponent } from '../components/dialogue-state.component.ts'
import { GameOverStateComponent } from '../components/game-over-state.component.ts'
import { MenuStateComponent } from '../components/menu-state.component.ts'
import { SessionState } from '../utils/session-state.ts'

/** How long a line of news stays. */
export const NEWS_LINE_MS = 3000
/** A line that was covered before this long has not been read, and comes again. */
export const NEWS_READ_MS = 1500
/** So long nothing else may be going on before a line begins: one scene often follows another. */
export const NEWS_CALM_MS = 300

/** Whether there is something the player looks at or answers, or a scene that has the controls: news waits. */
export function isPlayerBusy(scene: Scene): boolean {
  return [
    ControlLockComponent,
    DialogueStateComponent,
    AskStateComponent,
    MenuStateComponent,
    GameOverStateComponent,
  ].some((state) => SessionState.get(scene, state) !== null)
}
