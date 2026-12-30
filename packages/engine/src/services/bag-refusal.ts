import type { Scene } from 'excalibur'
import { ControlLockComponent } from '../components/control-lock.component.ts'
import { SessionState } from '../utils/session-state.ts'
import { heroOf, sitsOut } from './heroes.ts'
import { looksOn } from './looks-on.ts'
import { isRunPaused } from './run-pause.ts'
import { type HeroRefusal, heroRefusal, SaveRefusal } from './save-refusal.ts'

/** What only a bag that is open over a run waits for. */
export enum BagWait {
  /** The device that leads the run has paused it. */
  Pause = 'pause',
}

/** Why nothing in a bag can be used now. */
export type BagRefusal = HeroRefusal | BagWait

/**
 * Why `playerId` can use nothing of their bag now, or `null`. The page asks it, and so does the
 * device that leads for somebody at another one, whose page is a little behind.
 */
export function bagRefusal(scene: Scene, playerId: string): BagRefusal | null {
  const hero = heroOf(scene, playerId)
  // Whoever sits out may look, but a potion would be drunk for nothing.
  if (hero && sitsOut(hero)) return SaveRefusal.Defeated
  const refusal = heroRefusal(scene, playerId)
  if (refusal || !looksOn(scene)) return refusal
  // The lists run where the run is led: what is known of them here is that they hold the players.
  if (SessionState.get(scene, ControlLockComponent)) return SaveRefusal.Busy
  return isRunPaused(scene) ? BagWait.Pause : null
}
