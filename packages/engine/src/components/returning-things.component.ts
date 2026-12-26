import { Component } from 'excalibur'

/** A placed thing that is away for a while and comes back by itself. */
export interface ReturningThing {
  /** `ObjectPlacement.id` — the stable key, never an Excalibur entity id. */
  readonly placementId: string
  /** From when on it may come back, on the clock of whoever sent it away. */
  readonly atMs: number
}

/**
 * The things of this scene that come back by themselves, in no particular
 * order, on the session singleton. `DefeatSystem` puts them in and brings them
 * back. Everybody else reads here that a thing nobody sees is only away.
 */
export class ReturningThingsComponent extends Component {
  constructor(public readonly things: readonly ReturningThing[]) {
    super()
  }
}
