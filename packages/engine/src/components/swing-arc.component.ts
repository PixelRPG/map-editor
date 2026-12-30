import { type Actor, Component } from 'excalibur'
import type { Facing } from '../types/data/index.ts'

/** The streak of one hit: an actor in front of whoever hits, gone after a moment. Runtime only. */
export class SwingArcComponent extends Component {
  constructor(
    public readonly hitter: Actor,
    public readonly startedAtMs: number,
    public readonly facing: Facing,
    /** How far from the feet of the hitter it is drawn, in px. */
    public readonly radius: number,
    /** So long whoever hits draws back first. */
    public readonly startsAfterMs = 0,
  ) {
    super()
  }

  /** The step of the sweep that is drawn; `-1` before the first. */
  public step = -1
}
