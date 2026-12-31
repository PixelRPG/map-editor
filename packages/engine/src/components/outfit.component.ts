import { Component } from 'excalibur'
import type { SlotId } from '../types/data/index.ts'

/**
 * What somebody who is no hero holds and wears, by the place: ids of items. It is only seen: it makes nobody
 * stronger, and nobody can take it from them. A hero has a bag and slots instead (`EquipmentSystem`).
 */
export class OutfitComponent extends Component {
  constructor(public readonly itemIds: Readonly<Partial<Record<SlotId, string>>>) {
    super()
  }
}
