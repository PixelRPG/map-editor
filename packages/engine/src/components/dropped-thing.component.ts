import { Component } from 'excalibur'

/** Something an enemy left behind. It is in no file, so this is all that anybody can build it from. */
export interface DroppedThing {
  /** The id of its placement, new for each. */
  readonly id: string
  /** What the enemy leaves behind (`HostileComponent.dropItemId`): an item, or something of the library called the same. */
  readonly itemId: string
  readonly tileX: number
  readonly tileY: number
  readonly layerId: string
}

/** Marks what an enemy left behind. Of this run only, and gone with the map. */
export class DroppedThingComponent extends Component {
  constructor(public readonly thing: DroppedThing) {
    super()
  }
}
