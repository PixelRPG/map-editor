import { Component } from 'excalibur'
import type { Hand } from '../utils/coming-in.ts'

/**
 * Whose hand works the open menu, on the session singleton while it is only one:
 * the keys and buttons of the others do nothing in it. Finger and mouse work every
 * menu. Absent = everybody works it, like the title page, which nobody opened.
 *
 * `PlayAlongSystem` says whose it is, `InputSystem` listens to nobody else.
 */
export class MenuHandComponent extends Component {
  constructor(
    public readonly hand: Hand,
    /** Whether a cancel counts from anybody: nobody asked for this page, and one who does not play along may have the hand on it. */
    public readonly isLeftByAll = false,
  ) {
    super()
  }
}
