import { Component } from 'excalibur'

/**
 * What `RunPauseSystem` remembers of the last tick, on the session singleton.
 * True at first, so a key already down when the run begins asks for nothing.
 */
export class PauseControlComponent extends Component {
  public pauseWasHeld = true
  public escapeWasHeld = true
}
