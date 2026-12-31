import { type Actor, Component } from 'excalibur'
import type { TileCoord } from '../services/actor-tile.ts'

/**
 * On a hero who has a thing over the head. Both hands are busy, so there is no swing.
 *
 * The thing has no `TileTransformComponent` meanwhile: it is on no tile, so it blocks none,
 * nobody can use it, and nobody else needs to know that it is carried.
 */
export class CarriesComponent extends Component {
  /** Where the thing would be put down now. The save record says the same, so it is never lost. */
  public place: TileCoord
  /** `place` is near enough to put it there by the button. */
  public isInReach = true
  /** There is room to throw it, which is what the action button does then. */
  public canBeThrown = false
  /** The attack button puts it down, too: held since before the lift, it does not count. */
  public attackWasHeld = true

  /** Thrown at this device, and the leader did not let it go: nobody has lifted it anew. */
  public isGivenBack = false

  constructor(
    public readonly thing: Actor,
    public readonly layerId: string,
    place: TileCoord,
  ) {
    super()
    this.place = place
  }
}
