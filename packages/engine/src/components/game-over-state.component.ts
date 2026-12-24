import { Component } from 'excalibur'
import { SaveOffer } from '../services/save-offer.ts'

/** A run that ended because its story did. */
export interface GameEnding {
  /** What the author says at the end; empty = the game's own words. */
  readonly text: string
}

/**
 * The run is over: the hero this device plays is defeated, or the story has
 * reached its {@link GameEnding}. On the session singleton until another run
 * begins, and what comes first counts. Set by `GameOverSystem` or
 * `EndingSystem`, and by the loader when it happened on the way through a
 * door. Runtime and local: never saved, never sent, so whoever else is there
 * plays on.
 */
export class GameOverStateComponent extends Component {
  public readonly offer = new SaveOffer()

  /** @param ending `null` = a defeat. */
  constructor(public readonly ending: GameEnding | null = null) {
    super()
  }
}
