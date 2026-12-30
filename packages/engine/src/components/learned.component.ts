import { Component } from 'excalibur'

/**
 * What the players at this device have found out in this run, so that nothing
 * tells them again. On the session singleton, and handed on by the loader
 * through a door. Runtime and local: never saved, never sent.
 */
export class LearnedComponent extends Component {
  /** Who has swung once, by player id. */
  public readonly swung = new Set<string>()
  /** Who has taken the first steps. */
  public readonly walked = new Set<string>()
  /** They know that somebody can play along: it was said, or they went to see how. */
  public company = false
}
