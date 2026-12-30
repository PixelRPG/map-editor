import { Component } from 'excalibur'

/**
 * Whose turn it is while a list holds the game up: this player reads on, answers
 * and skips, and the others stand still. On the session singleton,
 * from the first thing the list waits for to its end.
 *
 * It names a player and never a device, so it means the same where that player
 * has a device of their own. Who has the turn when they have gone is worked out
 * by `whoseTurn`, and nothing here changes: it is theirs again when they are back.
 */
export class TurnComponent extends Component {
  constructor(
    /** Who set the list off; `null` = nobody did, so anybody reads on and answers. */
    public readonly playerId: string | null,
  ) {
    super()
  }
}
