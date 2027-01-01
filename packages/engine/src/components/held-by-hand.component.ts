import { Component, Vector } from 'excalibur'

/** Whoever builds has a finger or the button down on this walker, who stands still for so long. Runtime only. */
export class HeldByHandComponent extends Component {
  /** How they go on when they are let go. */
  public readonly velocity = Vector.Zero.clone()

  constructor(public readonly pointerId: number) {
    super()
  }
}
