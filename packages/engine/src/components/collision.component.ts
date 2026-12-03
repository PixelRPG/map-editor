import { Component } from 'excalibur'

/**
 * Marks an entity as physically blocking — the player and other
 * movement-controlled entities can't share its tile.
 *
 * Currently only single-tile collision is supported (`shape: 'tile'`).
 * The field exists so the engine can extend to `'rect'`/`'circle'`
 * shapes later without renaming this component.
 *
 * Read by `SolidThingSystem`: during a run the placement's tile is solid in
 * the ground plane, so the hero stops in front of it; in the editor nothing blocks.
 */
export class CollisionComponent extends Component {
  constructor(public shape: 'tile' = 'tile') {
    super()
  }
}
