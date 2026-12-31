import { Component } from 'excalibur'

/**
 * The things that went to pieces on this visit, by `ObjectPlacement.id`, on the session singleton.
 * They are whole again when somebody comes to the map the next time; till then nobody builds them.
 */
export class BrokenThingsComponent extends Component {
  constructor(public readonly placementIds: readonly string[]) {
    super()
  }
}
