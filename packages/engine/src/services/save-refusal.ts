import type { Scene } from 'excalibur'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import { hasBlockingRun } from './blocking-run.ts'
import { isHeroOf } from './save-snapshot.ts'

/** Why the game cannot be saved at this moment. */
export enum SaveRefusal {
  /** Somebody else's game: the file holds the world, and the host owns that. */
  Guest = 'guest',
  /** The hero has no hit points left; a load would begin with the defeat. */
  Defeated = 'defeated',
  /** An action list is running, and a file cannot say how far it got. */
  Busy = 'busy',
}

/**
 * Whether a save may be taken of `scene` now: `null`, or the reason why not.
 * With more than one reason it is the one that lasts longest. Walks the
 * entities, so ask on a request and not per frame.
 */
export function saveRefusal(scene: Scene, who: { isGuest: boolean; localPlayerId?: string }): SaveRefusal | null {
  if (who.isGuest) return SaveRefusal.Guest
  const hero = scene.world.entities.find((entity) => isHeroOf(entity, who.localPlayerId ?? LOCAL_PLAYER_ID))
  const hp = hero?.get(StatsRuntimeComponent)?.hp
  if (hp !== undefined && hp <= 0) return SaveRefusal.Defeated
  return hasBlockingRun(scene.world.entities) ? SaveRefusal.Busy : null
}
