import { Component } from 'excalibur'

/**
 * Whoever carries this speaks, and is drawn over the hero who stands before
 * them. Runtime only; written and taken away by `TalkFrontSystem`.
 */
export class DrawnInFrontComponent extends Component {
  constructor(
    /** The z to give back. */
    public ownZ: number,
    /** The z it has now, to notice that somebody else gave it another one. */
    public frontZ: number,
  ) {
    super()
  }
}
