import { Component, type Entity } from 'excalibur'
import type { Facing } from '../types/data/index.ts'

/** What the hero does with a thing that was tapped, once they are beside it. */
export type TapDeed = 'use' | 'strike'

/** The thing the hero is on the way to. */
export interface TapTarget {
  readonly thing: Entity
  readonly deed: TapDeed
}

/**
 * The way the hero is on because somebody tapped or clicked where they want to
 * go, on that hero while it lasts. A finger leads the hero of this device; the
 * hands of a stage (`stage/stage-hands.ts`) lead any of them. Local and runtime only:
 * what comes of it is ordinary input (`InputSourceComponent`).
 */
export class TapWalkComponent extends Component {
  constructor(
    /** The tile that was tapped, or the one the thing stands on. */
    public goal: { tileX: number; tileY: number },
    public readonly target: TapTarget | null = null,
    /** They stay where they are, and this button counts as pressed once. */
    public readonly press: 'action' | 'attack' | null = null,
    /** Water was tapped with something over the head: it is thrown in from where the way ends. */
    public readonly throws = false,
  ) {
    super()
  }

  /** Points in world pixels that are still to come, the next one first. */
  public corners: { readonly x: number; readonly y: number }[] = []
  /** Whether the way leads to the goal, and not only as near as one gets. */
  public arrives = false
  /** Which way to throw at the end of the way; `null` = there is no water to be had from there. */
  public throwFacing: Facing | null = null
  /** Where the feet were a step ago, in world pixels. */
  public readonly before = { x: 0, y: 0 }
  /** How long it has gone no further. */
  public heldUpMs = 0
  /** How often it was looked for anew because something was in the way. */
  public detours = 0
  /** How long ago it was looked for. */
  public plannedMs = 0
  /** The hero has the thing in front of them: this once the button counts as pressed. */
  public isThere = false
}
