import { Component } from 'excalibur'

/**
 * Whose hero was taken off this map while their seat waits for them, because
 * others play on here. When they are back they come to this map and to no other.
 * On the session singleton; runtime only and never saved.
 */
export class WaitedForComponent extends Component {
  constructor(public readonly playerIds: readonly string[]) {
    super()
  }
}
