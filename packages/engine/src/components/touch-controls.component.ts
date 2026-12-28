import { Component } from 'excalibur'
import type { TouchButton, TouchVerb } from '../services/touch-layout.ts'
import type { StickPoint } from '../services/virtual-stick.ts'

/** The thumb on the stick; its pointer id is of this run only. */
export interface StickHold {
  readonly pointerId: number
  readonly origin: StickPoint
  readonly knob: StickPoint
  /** Where the finger came down; the stick may stand beside it, to be on the screen as a whole. */
  readonly from: StickPoint
  readonly heldMs: number
  /** The finger has moved or stayed, so it is no tap. Until then nobody walks. */
  readonly steers: boolean
}

/** A finger that went down on a button, and whether it is still on it. */
export interface ButtonHold {
  readonly pointerId: number
  readonly verb: TouchButton
  on: boolean
}

/**
 * The fingers on the on-screen controls, on the session singleton. What they
 * mean is `TouchInputComponent`. Local and runtime only: it is
 * never saved and never sent.
 */
export class TouchControlsComponent extends Component {
  public stick: StickHold | null = null
  public buttons: ButtonHold[] = []
  /** Pressed since the last tick: a tap shorter than a frame still counts. */
  public tapped: TouchButton[] = []

  /** The buttons there are now, the same list until one comes or goes (`offerTouchVerb`). */
  public verbs: readonly TouchVerb[]

  /** @param declared The buttons of this project's game systems, the most used first. */
  constructor(public readonly declared: readonly TouchVerb[] = []) {
    super()
    this.verbs = declared
  }
}
