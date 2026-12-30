import { Component } from 'excalibur'

/**
 * On the session singleton where another device leads the run, while the scene that goes on
 * there can be skipped: what the leader said of it. The lists themselves are only there.
 */
export class LedSkipComponent extends Component {
  constructor(
    /** Which run of a list it is, so a word that comes late means no other one. */
    public readonly number: number,
    /** Whether a skip would save time beyond the text that is open (`ActionRunComponent.worthSkipping`). */
    public readonly isWorth: boolean,
  ) {
    super()
  }
}
