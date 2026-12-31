import { Component } from 'excalibur'

/**
 * How far from its resting step the player had the zoom of the run that ended,
 * on the session singleton of the map it ended on. Whoever plays again without
 * having zoomed the map since goes on with it, so neither Stop nor Play jumps.
 *
 * Runtime only, like `PlayCameraComponent`.
 */
export class PlayZoomLeftComponent extends Component {
  constructor(
    /** The zoom on the screen then. */
    public readonly zoom: number,
    public readonly steps: number,
  ) {
    super()
  }
}
