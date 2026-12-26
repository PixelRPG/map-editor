import { Component } from 'excalibur'

/**
 * Somebody on a layer below the hero: raised to hero height while no tile
 * there is drawn over their picture. The edges are distances from the actor's position.
 */
export interface FromBelow {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
  /** The x the z was computed for: walking sideways can lead under a tile. */
  lastX: number
}

/**
 * Marks an actor whose z follows its y.
 *
 * Runtime only, never serialised. `footOffset` is the distance from the
 * actor's position to the bottom edge of its picture; `lastY` is the y
 * the current z was computed for, so `DepthSortSystem` writes z (and
 * makes Excalibur re-sort its draw list) only when the actor moved.
 */
export class DepthSortComponent extends Component {
  /** Absent for whoever is on the hero plane. */
  public fromBelow?: FromBelow

  constructor(
    // Writable for one caller: a state overlay that swaps the picture.
    public footOffset: number,
    public lastY: number,
    public readonly elevation = 0,
  ) {
    super()
  }
}
