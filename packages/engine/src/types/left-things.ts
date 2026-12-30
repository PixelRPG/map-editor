/** Which way things went between two players: from whoever stopped to whoever plays on, or `back`. */
export type HandedWay = 'over' | 'back'

/** What a line of news tells of things that went from one player to another. */
export interface LeftThingsNews {
  readonly way: HandedWay
  /** The number of whoever stopped, or is back. */
  readonly number: number
  /** What they are called, where that is known. */
  readonly name?: string
  /** The number of whoever got the things; absent = they play alone, and nobody told them a number. */
  readonly to?: number
  readonly gold: number
  readonly items: readonly { readonly itemId: string; readonly qty: number }[]
  /** On the way back: some of it is gone by now. */
  readonly isLess?: boolean
}
