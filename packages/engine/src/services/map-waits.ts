import type { Scene } from 'excalibur'
import { WaitedForComponent } from '../components/waited-for.component.ts'
import { isAway } from '../utils/away.ts'
import { SessionState } from '../utils/session-state.ts'
import { whose } from './hero-arrival.ts'
import { heroesIn } from './heroes.ts'
import { mapsOfRun } from './scene-life.ts'
import { seatsOf } from './seats.ts'

/** What becomes of a map beside the one on the screen. */
export enum MapFate {
  /** Somebody plays on it. */
  Played = 'played',
  /** Nobody does, but a seat waits for somebody who was here last. */
  Held = 'held',
  /** Nobody comes back to it. */
  Over = 'over',
}

/** The players whose hero is on `scene`, or was when their line broke. */
export function fateOf(scene: Scene, localPlayerId: string): MapFate {
  const seats = seatsOf(scene.engine)
  let isWaited = false
  for (const playerId of [...heroesIn(scene).map(whose), ...waitedForOn(scene)]) {
    if (playerId === localPlayerId) return MapFate.Played
    const seat = seats.find((one) => one.playerId === playerId)
    if (seat && !isAway(seat)) return MapFate.Played
    isWaited ||= seat !== undefined
  }
  return isWaited ? MapFate.Held : MapFate.Over
}

export function waitedForOn(scene: Scene): readonly string[] {
  return SessionState.get(scene, WaitedForComponent)?.playerIds ?? []
}

/** Whether `scene` is where `playerId` comes when they are back, or `isWaited` = not any more. */
export function waitFor(scene: Scene, playerId: string, isWaited: boolean): void {
  const known = waitedForOn(scene)
  if (known.includes(playerId) === isWaited) return
  const playerIds = isWaited ? [...known, playerId] : known.filter((one) => one !== playerId)
  SessionState.set(scene, new WaitedForComponent(playerIds))
}

/** The map of the run `scene` belongs to that waits for `playerId`; `null` = none does. */
export function mapWaitingFor(scene: Scene, playerId: string): Scene | null {
  return mapsOfRun(scene).find((map) => waitedForOn(map).includes(playerId)) ?? null
}
