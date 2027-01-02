import { Component } from 'excalibur'

/**
 * On a hero without hearts while others play on: they are off the picture, go
 * along unseen with whoever they come back beside, and are there again when
 * `leftMs` is over. Runtime only and never saved.
 */
export class SitsOutComponent extends Component {
  static readonly isUnderway = true

  constructor(
    /** How much longer. It counts down in the run and stands still in a pause. */
    public leftMs: number,
    /** The tile of the hero they go along with, as of when they last followed. */
    public besideX: number | null = null,
    public besideY: number | null = null,
  ) {
    super()
  }
}
