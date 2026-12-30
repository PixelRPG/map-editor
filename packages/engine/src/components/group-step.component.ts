import { Component } from 'excalibur'

/**
 * On every hero: how they fare at the edge of the one picture for all who play
 * on this screen. `PlayerSystem` writes where they are held, `GatherHeroesSystem`
 * the times. Runtime only, never saved.
 */
export class GroupStepComponent extends Component {
  /** Which way the picture did not let them go in this frame: -1, 0 or 1. */
  public heldX = 0
  public heldY = 0
  /** For how long their player has pushed against it without a break. */
  public pushedMs = 0
  /** For how long their player has asked nothing of them. */
  public idleMs = 0
  /** For how long they have been out of the picture. */
  public lostMs = 0

  public get isHeld(): boolean {
    return this.heldX !== 0 || this.heldY !== 0
  }
}
