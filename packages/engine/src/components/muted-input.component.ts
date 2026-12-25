import { Component, type Keys } from 'excalibur'

/**
 * Keys and gamepad buttons (its stick is one, `LEFT_STICK`) that were down when a pause began or ended. Nobody
 * hears them until they have been let go of, so a press belongs to one side of
 * the pause only. On the session singleton only while there are any.
 */
export class MutedInputComponent extends Component {
  constructor(
    public readonly keys: Set<Keys>,
    public readonly buttons: Set<number>,
  ) {
    super()
  }
}
