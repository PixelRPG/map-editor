import type { Scene } from 'excalibur'
import { DoorTakenComponent } from '../components/door-taken.component.ts'
import type { EngineEvent, EngineEventMap } from '../types/engine-events.ts'
import { SessionState } from '../utils/session-state.ts'
import { whose } from './hero-arrival.ts'
import { heroesIn } from './heroes.ts'
import { waitedForOn } from './map-waits.ts'
import { shownMapOf } from './scene-life.ts'
import { isSeatedOverLine } from './seats.ts'

type Door = EngineEventMap[EngineEvent.TELEPORT_REQUESTED]

/**
 * Whom `door` takes along from `scene`; `null` = everybody who is there.
 *
 * Those who sit at this device share its screen, so they go together. Everybody else has a
 * device of their own, and a door takes whoever went through it.
 * A list that leads away is told to all who are there, and takes them all.
 */
export function whoGoes(scene: Scene, { playerId, takesAll }: Door): readonly string[] | null {
  if (playerId === undefined || takesAll) return null
  const isAlone = shownMapOf(scene) !== scene || isSeatedOverLine(scene.engine, playerId)
  const heroes = heroesIn(scene).map(whose)
  const goes = isAlone ? [playerId] : heroes.filter((one) => !isSeatedOverLine(scene.engine, one))
  // Whoever is away for a moment comes back to this map.
  return [...heroes, ...waitedForOn(scene)].every((one) => goes.includes(one)) ? null : goes
}

/** Whether `playerId` is on the way out of `scene`; without one, whether everybody is. */
export function isLeaving(scene: Scene, playerId?: string): boolean {
  const door = SessionState.get(scene, DoorTakenComponent)
  if (!door) return false
  return door.playerIds === null || (playerId !== undefined && door.playerIds.includes(playerId))
}

/** `playerIds` (`null` = everybody) are on the way out of `scene`. */
export function takeDoor(scene: Scene, playerIds: readonly string[] | null): void {
  const before = SessionState.get(scene, DoorTakenComponent)
  const isAll = playerIds === null || before?.playerIds === null
  SessionState.set(scene, new DoorTakenComponent(isAll ? null : [...(before?.playerIds ?? []), ...playerIds]))
}

/** They are gone, or stay after all. */
export function forgetDoor(scene: Scene, playerIds: readonly string[] | null): void {
  const left = playerIds && SessionState.get(scene, DoorTakenComponent)?.playerIds
  const others = left?.filter((one) => !playerIds?.includes(one)) ?? []
  if (others.length > 0) SessionState.set(scene, new DoorTakenComponent(others))
  else SessionState.unset(scene, DoorTakenComponent)
}
