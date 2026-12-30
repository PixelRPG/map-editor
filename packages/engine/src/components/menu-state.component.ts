import { Component } from 'excalibur'
import type { MenuPage } from '../types/MenuPage.ts'

/**
 * The menu that is open, on the session singleton for as long as it is.
 * Written with the functions of `services/menu-state.ts`; `MenuSystem` draws
 * the top page. A page of this device: never saved, never sent.
 */
export class MenuStateComponent extends Component {
  /** Goes up with every change of the stack. A moved cursor is none. */
  public revision = 0

  constructor(
    /** Lowest page first. Never empty. */
    public stack: readonly MenuPage[],
    /**
     * Opened by somebody who plays along or looks on, in a run another device leads: it
     * goes on behind the menu. Such a menu comes with no `PausedComponent` of its own.
     */
    public readonly isOverRun = false,
  ) {
    super()
  }
}
