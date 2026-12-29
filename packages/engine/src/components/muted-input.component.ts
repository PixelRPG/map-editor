import { Component, type Keys } from 'excalibur'

/**
 * Keys and gamepad buttons (a stick is one, `LEFT_STICK`) that were down when a
 * pause began or ended, the buttons by the place of their pad: another player's
 * same button is another one. Nobody
 * hears them until they have been let go of, so a press belongs to one side of
 * the pause only. On the session singleton only while there are any.
 */
export class MutedInputComponent extends Component {
  constructor(
    public readonly keys: Set<Keys>,
    public readonly buttons: Map<number, Set<number>>,
  ) {
    super()
  }
}
