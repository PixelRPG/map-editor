import { Component } from 'excalibur'

/** Something an enemy left behind, or that was in a thing that broke. It is in no file, so this is all that anybody can build it from. */
export interface DroppedThing {
  /** The id of its placement, new for each. */
  readonly id: string
  /** What it is (`dropItemId` of `HostileComponent` or `CarriableComponent`): an item, or something of the library called the same. */
  readonly itemId: string
  readonly tileX: number
  readonly tileY: number
  readonly layerId: string
  /** The placement it was in, which is gone for good once somebody takes this. Only the device that leads asks. */
  readonly from?: string
}

/** Marks what was left behind. Of this run only, and gone with the map. */
export class DroppedThingComponent extends Component {
  constructor(public readonly thing: DroppedThing) {
    super()
  }
}
