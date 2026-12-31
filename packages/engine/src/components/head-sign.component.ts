import { Component, type Graphic, type ScreenElement } from 'excalibur'
import type { PixelRows } from '../services/pixel-picture.ts'

/** Somebody with a sign over the head for a moment. Runtime only. */
export class HeadSignComponent extends Component {
  public ageMs = 0
  /** What is drawn, `null` before the first frame. */
  public element: ScreenElement | null = null
  /** Of a sign every game has: how large its pixels are in the element. */
  public drawn = ''
  /** It is under the feet. */
  public isBelow = false

  /** `picture`: one of a sheet of the game, or the rows of a sign every game has. */
  constructor(public readonly picture: Graphic | PixelRows) {
    super()
  }
}
