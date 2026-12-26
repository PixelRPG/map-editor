import { Component } from 'excalibur'

/**
 * Grid-movement speed in tiles per second, as a runtime component.
 *
 * `PlayerSystem` gets the hero's speed from the flat
 * {@link CharacterDefinition} view model; everybody else who walks is an
 * ordinary placement and has it here.
 */
export class MovementComponent extends Component {
  constructor(public readonly tilesPerSec: number) {
    super()
  }
}
