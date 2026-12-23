import { Component } from 'excalibur'
import { SaveOffer } from '../services/save-offer.ts'

/**
 * The hero this device plays is defeated, and the run with it: on the session
 * singleton until another one begins. Set by `GameOverSystem`, and by the
 * loader when it happened on the way through a door. Runtime and local: never
 * saved, never sent, so whoever else is there plays on.
 */
export class GameOverStateComponent extends Component {
  public readonly offer = new SaveOffer()
}
