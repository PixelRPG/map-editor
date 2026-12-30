import { Component, type ScreenElement } from 'excalibur'

/** So long the words stand over the heads when somebody new is there. */
export const WORDS_SHOWN_MS = 4000

/**
 * On a hero while several play: says over their head who plays them. It counts the time by
 * itself, so each hero's words come and go on their own. Runtime only.
 */
export class HeroMarkComponent extends Component {
  /** So long the words still stand there because somebody is new. */
  public newMs = WORDS_SHOWN_MS
  /** Since when another hero is close; `null` = nobody is. */
  public closeMs: number | null = null
  /** The number stands in for the name, until the words go. */
  public asNumber = false
  /** So long the words still wait for whatever had their place. */
  public waitsMs = 0
  /** How much of the words is seen, 0 to 1. */
  public seen = 0
  /** The mark is under the feet, because there is no room over the head. */
  public isBelow = false
  /** What is read now; `null` = only the drop. */
  public text: string | null = null
  public drop: ScreenElement | null = null
  public word: ScreenElement | null = null

  constructor(
    /** Whose it is: the number of the player. */
    public readonly number: number,
  ) {
    super()
  }
}
