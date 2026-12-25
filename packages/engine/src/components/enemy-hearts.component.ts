import { Component, type ScreenElement } from 'excalibur'

/** An enemy that was just hit and shows how many hearts it still has. Runtime only. */
export class EnemyHeartsComponent extends Component {
  /** What is drawn, `null` before the first frame. */
  public element: ScreenElement | null = null
  /** Which picture that is. */
  public drawn = ''

  constructor(public untilMs: number) {
    super()
  }
}
