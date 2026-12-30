import type { System } from 'excalibur'

/**
 * A system that changes the map itself for as long as a run is on. A map that is entered again has two scenes
 * for a moment, and only one of them may hold it: the other would undo what that one did, or take it for the map.
 */
export interface HoldsMap extends System {
  /** Give the map back as it was, or take it again. */
  holdMap(isHeld: boolean): void
}

export function holdsMap(system: System): system is HoldsMap {
  return 'holdMap' in system
}
