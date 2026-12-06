import { Component } from 'excalibur'

/**
 * Names the bag an actor carries: the player id key into
 * `GameSaveRecord.players`, nothing more.
 *
 * The quantities live once, in the save record. Mirroring them here would
 * be a second copy every writer has to keep in step, and the record is
 * what a save file and a peer read. Attached to the player actor by
 * `InventorySystem`, so anything that holds the actor (a shop, a hostile's
 * touch) can say whose bag it means without knowing how the record is
 * filed. Runtime only.
 */
export class InventoryComponent extends Component {
  constructor(public readonly playerId: string) {
    super()
  }
}
