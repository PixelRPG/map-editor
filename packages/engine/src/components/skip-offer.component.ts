import { Component } from 'excalibur'

/**
 * On the session singleton while the Skip control is on screen. Written
 * only by `SkipControlSystem`; a host reads its presence to know that a
 * back press now belongs to the scene (`RuntimeSnapshot.skipOffered`). Runtime and
 * local, never saved and never sent.
 */
export class SkipOfferComponent extends Component {
  /** Last tick's `skipHeld`. True at first, so a key already down when the control appears asks for nothing. */
  public skipWasHeld = true
}
