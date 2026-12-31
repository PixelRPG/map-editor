/** Somebody who plays on another map of the run than the one that is asked about. */
export interface PlaysElsewhere {
  readonly playerId: string
  /** Which of the players, from 1 on. */
  readonly number: number
  /** Where they gave one, at a device of their own. */
  readonly name?: string
  readonly mapId: string
  /** Absent where heroes have none. */
  readonly hearts?: { readonly hp: number; readonly maxHp: number }
}
