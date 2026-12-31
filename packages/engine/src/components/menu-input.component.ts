import { Component } from 'excalibur'
import type { MenuPressMemory } from '../services/menu-press.ts'

/** A finger or mouse button that went down on the open page. */
export interface MenuPointerPress {
  readonly pointerId: number
  /** The row it went down on, `null` between two of them. */
  readonly row: number | null
  /** Whether it is still on that row. */
  on: boolean
  /** Where it went down, in logical pixels, and the first row shown then. */
  readonly from: { readonly x: number; readonly y: number }
  readonly fromFirst: number
  /** It has moved the rows, or gone further than a finger trembles: it picks nothing any more. */
  strayed: boolean
}

/** What `MenuSystem` remembers of the player's hands, on the session singleton while a menu is open. */
export class MenuInputComponent extends Component implements MenuPressMemory {
  /** True at first: whatever opened the menu has to come up before it can pick. */
  public confirmWasHeld = true
  public cancelWasHeld = true
  public menuWas = 0
  /** The direction to the side (-1, 0, 1). */
  public sideWas = 0
  public press: MenuPointerPress | null = null
  /** When the page on top starts to hear pointers, on the menu's own clock: a pause hands out no time. */
  public hearsFrom = 0
  /** The same for keys and controller. */
  public hearsKeysFrom = 0
}
