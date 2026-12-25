import { Component } from 'excalibur'

/** Something the player got, to be told in one line. */
export interface Gain {
  /** `null` = gold. */
  readonly itemId: string | null
  qty: number
  /** It went straight into use, which is the news then. */
  isInUse: boolean
}

/**
 * What the player got and has not been told yet, on the session singleton;
 * the first one is on the screen. Runtime only and never saved. A door hands
 * it on, so what somebody gives on the way out is told on the other side.
 */
export class GainNewsComponent extends Component {
  constructor(
    public readonly gains: Gain[] = [],
    /** How long the first one has been there to read. */
    public shownMs = 0,
  ) {
    super()
  }
}
