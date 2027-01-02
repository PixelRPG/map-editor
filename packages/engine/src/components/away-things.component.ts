import { Component } from 'excalibur'

/** Something that is gone for this visit. */
export interface AwayThing {
  /** Its `ObjectPlacement.id`. */
  readonly placementId: string
  /** What became of it: in pieces, or under water. */
  readonly how: 'broke' | 'sank'
}

/**
 * The things that are gone for this visit, on the session singleton. They are whole and at home again
 * when somebody comes to the map the next time; till then nobody builds them.
 */
export class AwayThingsComponent extends Component {
  constructor(public readonly things: readonly AwayThing[]) {
    super()
  }
}
