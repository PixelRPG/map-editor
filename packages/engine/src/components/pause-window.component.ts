import { Component } from 'excalibur'

/** The input of the pause window, on the session singleton for as long as the window is there. */
export class PauseWindowComponent extends Component {
  /** Last tick's buttons. True at first: whatever opened the pause has to come up before it can close it. */
  public confirmWasHeld = true
  public cancelWasHeld = true
  /** The pointer that went down on "Continue", and whether it is still on it. */
  public press: { readonly pointerId: number; on: boolean } | null = null
}
