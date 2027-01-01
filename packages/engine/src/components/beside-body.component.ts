import { Component, type Entity } from 'excalibur'

/** On what is drawn over or under somebody and is an entity of its own: it belongs to `body` and is seen where they are. */
export class BesideBodyComponent extends Component {
  constructor(public readonly body: Entity) {
    super()
  }
}
