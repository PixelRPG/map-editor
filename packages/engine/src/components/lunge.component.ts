import { Component } from 'excalibur'

/** Whoever has just hit somebody: their picture is a short step ahead of them and comes back. Runtime only. */
export class LungeComponent extends Component {
  constructor(
    public startedAtMs: number,
    /** How far it is at first, in map px. */
    public x: number,
    public y: number,
  ) {
    super()
  }

  /** What is left of the step now. */
  public left = 1
}
