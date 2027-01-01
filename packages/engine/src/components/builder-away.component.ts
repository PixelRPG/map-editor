import { Component } from 'excalibur'
import type { HeroStart } from '../services/hero-start.ts'

/** What the camera showed when the tools came. */
export interface BuilderView {
  readonly x: number
  readonly y: number
  readonly zoom: number
}

/**
 * What a map remembers of whoever took the tools into its run, until their hero is back.
 * On the session singleton; runtime only and never saved.
 */
export class BuilderAwayComponent extends Component {
  /** The tiles that were left without a word, as nobody else is in the run, by the players who stood there. */
  readonly stoodOn = new Map<string, HeroStart>()
  /** Where the hero of whoever built comes back, and nobody else; `null` = where they were. Used once. */
  comesTo: HeroStart | null = null
  /** They build on another map by now. */
  isOver = false

  constructor(public readonly view: BuilderView | null = null) {
    super()
  }
}
