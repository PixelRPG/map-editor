import type { Scene } from 'excalibur'
import { HudStateComponent } from '../components/hud-state.component.ts'
import { SessionState } from '../utils/session-state.ts'
import { playingHand } from './keyboard-seen.ts'

/** The HUD slot that says how one walks. */
export const WALK_HINT_SLOT = 'walk-hint'

/** Whether the player is being told how one walks with a finger: the stick waits for them then. */
export function isStickExplained(scene: Scene): boolean {
  if (playingHand(scene.engine) !== 'finger') return false
  const line = SessionState.get(scene, HudStateComponent)?.values.get(WALK_HINT_SLOT)
  if (typeof line !== 'object' || !('text' in line)) return false
  // The screen is the first player's.
  return !line.players || line.players.includes(1)
}
