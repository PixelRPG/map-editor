import { Component } from 'excalibur'

/**
 * On a body whose place comes from the device that leads the run. Nothing here
 * moves it: it is where it is said to be, looks where it is said to look, and
 * its feet go as this says. Runtime and local: never saved, never sent.
 */
export class LedBodyComponent extends Component {
  /** Whether it walks just now. */
  public walks = false
  /** Whether it is one that goes on foot, so that its steps are heard: people and friends, no enemy and no pushed thing. */
  public onFoot = false
  /** For a hero: the number their player goes by where the run is led. The seats of this device say nothing about them. */
  public playerNumber = 1
}
