import type { Scene } from 'excalibur'
import { HudStateComponent } from '../components/hud-state.component.ts'
import { SessionState } from '../utils/session-state.ts'
import { playingHand } from './keyboard-seen.ts'

/** The HUD slot that says how one walks. */
export const WALK_HINT_SLOT = 'walk-hint'

/** Whether the player is being told how one walks with a finger: the stick waits for them then. */
export function isStickExplained(scene: Scene): boolean {
  return (
    playingHand(scene.engine) === 'finger' &&
    Boolean(SessionState.get(scene, HudStateComponent)?.values.get(WALK_HINT_SLOT))
  )
}
