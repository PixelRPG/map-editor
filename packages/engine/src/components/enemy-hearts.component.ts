import { Component, type ScreenElement } from 'excalibur'

/** An enemy that was just hit and shows how many hearts it still has. Runtime only. */
export class EnemyHeartsComponent extends Component {
  /** What is drawn, `null` before the first frame. */
  public element: ScreenElement | null = null
  /** Which picture that is. */
  public drawn = ''
  /** How wide it may be, in pixels of the bar `size` device pixels wide each; it does not change with each step. */
  public room: { readonly pixels: number; readonly size: number } | null = null
  /** It is under the feet. */
  public isBelow = false

  constructor(public untilMs: number) {
    super()
  }
}
