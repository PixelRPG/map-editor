import { Component } from 'excalibur'

/**
 * The tile a thing stood on before anything moved it in this run, so it can
 * be put back when the run ends.
 *
 * Attached by whichever mover touches the thing first
 * (`NpcMovementSystem` or a move route, through `rememberHome`); a later
 * mover leaves it alone. Runtime only, dropped when the run ends.
 */
export class HomeTileComponent extends Component {
  constructor(
    public readonly tileX: number,
    public readonly tileY: number,
  ) {
    super()
  }
}
