import { Component } from 'excalibur'

/**
 * The things that are gone for this visit, by `ObjectPlacement.id`, on the session singleton: one
 * went to pieces. They are whole and at home again when somebody comes to the map the next time; till
 * then nobody builds them.
 */
export class AwayThingsComponent extends Component {
  constructor(public readonly placementIds: readonly string[]) {
    super()
  }
}
