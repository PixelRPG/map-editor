import type { Scene } from 'excalibur'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import { GameOverStateComponent } from '../components/game-over-state.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import { SessionState } from '../utils/session-state.ts'
import { hasBlockingRun } from './blocking-run.ts'
import { hasDefeatListWaiting } from './defeat-list.ts'
import { heroOf, sitsOut } from './heroes.ts'
import type { SaveWrite } from './save-store.ts'

/** Why the game cannot be saved at this moment. */
export enum SaveRefusal {
  /** Somebody else's game: the file holds the world, and the host owns that. */
  Guest = 'guest',
  /** The hero has no hit points left; a load would begin with the defeat. */
  Defeated = 'defeated',
  /** An action list is running, and a file cannot say how far it got. */
  Busy = 'busy',
}

/** Why there is nothing to save, or nowhere to put it. No player reads these: there is no way to ask then. */
export enum SaveImpossible {
  /** Nobody is playing. */
  NoRun = 'no-run',
  /** This host has no store. */
  NoStore = 'no-store',
}

/** Why a save that was asked for is not there; the last kind is the store's own answer. */
export type SaveFailure = SaveImpossible | SaveRefusal | Exclude<SaveWrite, SaveWrite.Written>

/** The reasons that lie with the hero and not with whose game it is. */
export type HeroRefusal = Exclude<SaveRefusal, SaveRefusal.Guest>

/**
 * Why the hero of `localPlayerId` can begin nothing now, or `null`. With both
 * reasons it is the one that lasts longer. Walks the entities, so ask on a
 * request and not per frame.
 */
export function heroRefusal(scene: Scene, localPlayerId: string): HeroRefusal | null {
  if (SessionState.get(scene, GameOverStateComponent)) return SaveRefusal.Defeated
  const hero = heroOf(scene, localPlayerId)
  const hp = hero?.get(StatsRuntimeComponent)?.hp
  // One who sits out while others play on is written down as back on their feet.
  if (hero && !sitsOut(hero) && hp !== undefined && hp <= 0) return SaveRefusal.Defeated
  const { entities } = scene.world
  return hasBlockingRun(entities) || hasDefeatListWaiting(entities) ? SaveRefusal.Busy : null
}

/**
 * Whether a save may be taken of `scene` now: `null`, or the reason why not.
 * With more than one reason it is the one that lasts longest. Walks the
 * entities, so ask on a request and not per frame.
 */
export function saveRefusal(scene: Scene, who: { isGuest: boolean; localPlayerId?: string }): SaveRefusal | null {
  if (who.isGuest) return SaveRefusal.Guest
  return heroRefusal(scene, who.localPlayerId ?? LOCAL_PLAYER_ID)
}
