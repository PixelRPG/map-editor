import type { Scene } from 'excalibur'
import { DoorTakenComponent } from '../components/door-taken.component.ts'
import type { EngineEvent, EngineEventMap } from '../types/engine-events.ts'
import { SessionState } from '../utils/session-state.ts'
import { heroesIn, isHeroOf } from './heroes.ts'
import { shownMapOf } from './scene-life.ts'

type Door = EngineEventMap[EngineEvent.TELEPORT_REQUESTED]

/**
 * Whom `door` takes along from `scene`; `null` = everybody who is there.
 *
 * On a map beside the screen each player sits at a device of their own, so a door takes
 * whoever went through it. A list that leads away is told to all who are there, and takes them all.
 */
export function whoGoes(scene: Scene, { playerId, takesAll }: Door): readonly string[] | null {
  if (playerId === undefined || takesAll || shownMapOf(scene) === scene) return null
  return heroesIn(scene).every((hero) => isHeroOf(hero, playerId)) ? null : [playerId]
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
