import { Component } from 'excalibur'

/**
 * The intent the on-screen touch controls are producing RIGHT NOW:
 * joystick vector plus the action / attack / pause buttons, neutral while no
 * finger is on them.
 *
 * Deliberately NOT {@link InputSourceComponent}. That component is the
 * single contract gameplay reads, and `InputSystem` overwrites it from
 * the keyboard every tick; a second writer touching it directly would
 * have its intent erased within the same frame. So `TouchControlSystem`
 * writes HERE and `InputSystem` merges the two producers into the one
 * component gameplay sees. Transport-ready rule 3 holds: an input
 * *source* is a producer, never a second source of truth.
 *
 * `moveX`/`moveY` arrive pre-normalised (`stickVector` in
 * `services/virtual-stick.ts` quantises to the same eight vectors the
 * keyboard can produce, diagonals scaled by `1/sqrt(2)`), so a thumb and
 * an arrow key move the hero at exactly the same speed.
 */
export class TouchInputComponent extends Component {
  constructor(
    public moveX = 0,
    public moveY = 0,
    public actionHeld = false,
    public attackHeld = false,
    public pauseHeld = false,
  ) {
    super()
  }
}
