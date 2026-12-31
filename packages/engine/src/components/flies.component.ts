import { Component } from 'excalibur'
import type { Flight } from '../services/throw-way.ts'

/**
 * On a thing that was thrown and is still in the air. It is on the tile where it lands from the
 * moment of the throw, so nobody walks in there and no save is wrong; only nobody can lift it yet.
 * On the device that leads.
 */
export class FliesComponent extends Component {
  /** `null` until the frame after the throw, so that nobody is hit by what nobody has seen fly. */
  public ageMs: number | null = null

  constructor(public readonly flight: Flight) {
    super()
  }
}
