import { Component } from 'excalibur'

/**
 * The tile the arrow keys are on, for somebody who works without a pointer.
 * It stays when the cursor is hidden, so that the next key goes on from there.
 */
export class MapCursorComponent extends Component {
  constructor(
    public x: number,
    public y: number,
    public shown = true,
  ) {
    super()
  }
}
