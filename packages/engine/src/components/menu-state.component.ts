import { Component } from 'excalibur'
import type { MenuPage } from '../types/MenuPage.ts'

/**
 * The menu that is open, on the session singleton for as long as it is.
 * Written with the functions of `services/menu-state.ts`; `MenuSystem` draws
 * the top page. Runtime and local, like the pause: never saved, never sent.
 */
export class MenuStateComponent extends Component {
  /** Goes up with every change of the stack. A moved cursor is none. */
  public revision = 0

  /** Lowest page first. Never empty. */
  constructor(public stack: readonly MenuPage[]) {
    super()
  }
}
