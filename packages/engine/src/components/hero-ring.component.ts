import { Component } from 'excalibur'

/** The ring under the feet of a hero, a child of theirs, while several play. Runtime only. */
export class HeroRingComponent extends Component {
  constructor(
    /** Whose it is: the number of the player. */
    public readonly number: number,
  ) {
    super()
  }
}
