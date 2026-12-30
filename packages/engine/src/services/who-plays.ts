import type { Scene } from 'excalibur'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { seatsOnMap } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import { looksOn } from './looks-on.ts'
import { seatsOf } from './seats.ts'

/**
 * How many play now: everybody with a hero in the game, also one who sits out or
 * whose gamepad is gone, but not somebody at another device from whom nothing comes.
 */
export function howManyPlay(engine: object): number {
  return Math.max(1, seatsOnMap(seatsOf(engine)).length)
}

/** Let the conditions of `scene` know how many play now. One that looks on is told by whoever leads. */
export function countWhoPlays(scene: Scene): void {
  const store = SessionState.get(scene, GameSaveStateComponent)
  if (!store || looksOn(scene)) return
  if (store.countPlaying(howManyPlay(scene.engine))) SessionState.notifyMutation(scene, store)
}
