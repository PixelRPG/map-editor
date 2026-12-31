import type { Facing } from './Facing'

/**
 * A place in one picture of a sheet, in its pixels: `x` from its middle, to the right, and `y` from its
 * upper edge. From the middle, because a sheet that gets wider adds room on both sides.
 */
export interface SheetPoint {
  readonly x: number
  readonly y: number
}

/** What the engine guessed wrong about somebody who stands and looks one way. */
export interface SidePoints {
  /** Where they hold something. */
  readonly hand?: SheetPoint
  /** The top of the head, in its middle: a hat and what is carried go there. */
  readonly head?: SheetPoint
}

/** As one sees the figure when it looks that way. A side drawn as the other one in a mirror has none of its own. */
export type SheetPoints = Partial<Record<Facing, SidePoints>>
