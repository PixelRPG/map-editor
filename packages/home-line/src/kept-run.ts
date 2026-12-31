import type { KeptSeat, SaveFile, Seat } from '@pixelrpg/engine'

/** Somebody who plays along, with what brings them back to their seat and their hero. */
export interface KeptFriend extends KeptSeat {
  readonly name: string | null
  /** Whose hero is theirs; `null` = they look on. */
  readonly playerId: string | null
}

/** A run with others, as far as it is not in its save. */
export interface KeptRun {
  readonly gamePath: string
  readonly projectId: string
  readonly gameName: string
  readonly code: string
  readonly friends: readonly KeptFriend[]
  /** The run has ended, the game is being built, and `friends` wait for the next one. */
  readonly isBuilding: boolean
}

/** One that broke off, because the app went away in the middle of it. */
export interface BrokenRun extends KeptRun {
  readonly id: string
  /** When the app was still there, by the clock on the wall. */
  readonly aliveAt: number
  /** Those who played at the device that led, where it was more than one. */
  readonly company?: readonly Seat[]
  readonly save: SaveFile
}
