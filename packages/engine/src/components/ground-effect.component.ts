import { Component } from 'excalibur'

/**
 * What the ground underfoot does to the actor standing on it. Neutral
 * data: it names no water, and whoever reads it only applies the number.
 * Absent means the ground does nothing.
 *
 * Written by the system that knows the ground (`SwimSystem`), on a tile
 * step and on arrival. Runtime only: no spec, no inspector row, never
 * persisted — the tile under the actor is the truth it is derived from.
 */
export class GroundEffectComponent extends Component {
  constructor(
    /** Factor on the speed the actor walks at under its own input. */
    public readonly speedFactor: number,
    /** How deep the actor stands in the ground, in px: that much of its picture is not drawn. */
    public readonly sunkPx: number = 0,
  ) {
    super()
  }
}
