import type { AnimationFrame } from './AnimationFrame.ts'

/**
 * How the same picture in neighbouring cells goes along:
 * - `apart`: each begins with another step, as flames do;
 * - `wind`: one after the other, so that it goes over a meadow;
 * - `together`: all in step, for water that flows from one cell into the next.
 */
export type MovesWithNeighbours = 'apart' | 'wind' | 'together'

/**
 * How a picture moves by itself, wherever it is shown: on the ground, as part of a picture of several
 * tiles, as a thing, in a state of a thing, in the hand. No cell and no thing has to name it.
 */
export interface PictureMovement {
  /**
   * The steps, over and over again. The picture itself is one of them only where it is named, and
   * it is what stands still: in an older app, from afar, and where somebody wants no motion.
   */
  frames: AnimationFrame[]
  /** Absent = `apart`. */
  neighbours?: MovesWithNeighbours
}
