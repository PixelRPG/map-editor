import { Component } from 'excalibur'

/** The placed thing under the pointer, or under the tile the arrow keys are on, while things are chosen. */
export class PointedPlacementComponent extends Component {
  constructor(public readonly placementId: string) {
    super()
  }
}
