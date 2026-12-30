import { Component } from 'excalibur'
import type { SlotId } from '../types/data/index.ts'

/** A place on somebody where they wear something. The hand has numbers of its own (`EquippedHandComponent`). */
export type WornPlace = Exclude<SlotId, 'hand'>

/**
 * What the actor wears, by the place: ids of items. Written by `EquipmentSystem` alone, when a slot
 * changes and when the actor first appears. Runtime only: the record's `equipped` is the one truth it is
 * derived from. Nobody who wears nothing has it.
 */
export class WornGearComponent extends Component {
  constructor(public readonly itemIds: Readonly<Partial<Record<WornPlace, string>>>) {
    super()
  }
}
