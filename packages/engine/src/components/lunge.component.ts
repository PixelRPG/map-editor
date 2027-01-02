import { Component, type Graphic } from 'excalibur'
import type { Facing } from '../types/data/index.ts'

/** A thing in a hand: its picture, and where its far end points on it (`farEndOf`). */
export interface HeldThing {
  readonly picture: Graphic
  readonly farEnd: number | null
}

/** Whoever has just hit somebody: their picture draws back, goes a short step ahead of them and comes back. Runtime only. */
export class LungeComponent extends Component {
  static readonly isUnderway = true

  constructor(
    public readonly startedAtMs: number,
    public readonly lastsMs: number,
    public readonly facing: Facing,
    /** What is in their hand; `null` for an empty one. */
    public readonly held: HeldThing | null,
  ) {
    super()
  }

  /** How far ahead the picture is now, 1 = as far as it goes (`hitStep`). */
  public step = 0
  /** The swing is through, and the rest is the way back. */
  public isOver = false
}
