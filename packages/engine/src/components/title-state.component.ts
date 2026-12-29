import { Component } from 'excalibur'
import { SaveOffer } from '../services/save-offer.ts'

/**
 * The title page of the game, on the session singleton for as long as it is
 * shown. The scene below it is never stepped, not even once: its run is not the
 * one the player begins. Never saved; the others are told that somebody
 * is choosing a game.
 */
export class TitleStateComponent extends Component {
  public readonly offer = new SaveOffer()

  /** @param picture where the picture behind the page is loaded from; `null` = the colour alone. */
  constructor(public readonly picture: string | null = null) {
    super()
  }
}
