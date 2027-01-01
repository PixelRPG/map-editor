import type { Scene } from 'excalibur'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import { ActionRunComponent } from '../components/action-run.component.ts'
import { GameOverStateComponent } from '../components/game-over-state.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import { numberOfPlayer } from '../utils/players.ts'
import { SessionState } from '../utils/session-state.ts'
import { hasBlockingRun } from './blocking-run.ts'
import { hasDefeatListWaiting } from './defeat-list.ts'
import { whose } from './hero-arrival.ts'
import { heroesIn, heroOf, sitsOut } from './heroes.ts'
import type { SaveWrite } from './save-store.ts'
import { isHeld, mapsOfRun } from './scene-life.ts'
import { canEndWithoutThem, isSceneUnderWay } from './scene-under-way.ts'
import { seatsOf } from './seats.ts'

/** Why the game cannot be saved at this moment. */
export enum SaveRefusal {
  /** Somebody else's game: the file holds the world, and the host owns that. */
  Guest = 'guest',
  /** The hero has no hit points left; a load would begin with the defeat. */
  Defeated = 'defeated',
  /** An action list is running, and a file cannot say how far it got. */
  Busy = 'busy',
  /** Something is under way on another map of the run, where somebody plays. */
  Elsewhere = 'elsewhere',
  /** The same on a map where everybody is away, and it needs them. */
  Away = 'away',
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

/** The reasons that lie with the hero and not with whose game it is, or with another map. */
export type HeroRefusal = SaveRefusal.Defeated | SaveRefusal.Busy

/** The reasons that pass while the run goes on. */
export type RunRefusal = Exclude<SaveRefusal, SaveRefusal.Guest>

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
 * Why the run cannot be saved now, whichever of its maps is asked. What is under way on a map
 * that is held is no reason if it can be brought to its end first (`endScene`), which
 * the save then does. Walks the entities.
 */
export function runRefusal(scene: Scene, localPlayerId: string): RunRefusal | null {
  const refusal = heroRefusal(scene, localPlayerId)
  if (refusal) return refusal
  const others = mapsOfRun(scene).filter((map) => map !== scene && isSceneUnderWay(map))
  if (others.some((map) => !isHeld(map))) return SaveRefusal.Elsewhere
  return others.every((map) => canEndWithoutThem(map)) ? null : SaveRefusal.Away
}

/** Who is away in the middle of something on another map, so that nothing can be saved. */
export function whoHoldsUp(scene: Scene, localPlayerId: string = LOCAL_PLAYER_ID): Somebody | null {
  const map = mapsOfRun(scene).find((one) => isHeld(one) && isSceneUnderWay(one))
  if (!map) return null
  const run = map.world.entities.map((entity) => entity.get(ActionRunComponent)).find((one) => one?.blocking)
  const seats = seatsOf(scene.engine)
  const seat = seats.find(({ playerId }) => playerId === (run?.playerId ?? heroesIn(map).map(whose)[0]))
  if (!seat) return null
  const { source, playerId } = seat
  return {
    number: numberOfPlayer(playerId, seats, localPlayerId),
    ...(source.kind === 'line' && source.name && { name: source.name }),
  }
}

/** How the words call a player: by their number, or the name their device has. */
export interface Somebody {
  readonly number: number
  readonly name?: string
}

/**
 * Whether a save may be taken of `scene` now: `null`, or the reason why not.
 * With more than one reason it is the one that lasts longest. Walks the
 * entities, so ask on a request and not per frame.
 */
export function saveRefusal(scene: Scene, who: { isGuest: boolean; localPlayerId?: string }): SaveRefusal | null {
  if (who.isGuest) return SaveRefusal.Guest
  return runRefusal(scene, who.localPlayerId ?? LOCAL_PLAYER_ID)
}
