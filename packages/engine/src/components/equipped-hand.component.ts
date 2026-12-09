import { Component } from 'excalibur'

/**
 * What the actor holds in its hand, as numbers: how far it reaches, how
 * long a swing takes and how hard it pushes. Neutral data: it names
 * nothing about fighting, and whoever reads it decides what to do with it.
 *
 * Written by `EquipmentSystem` alone, when the hand slot changes and when
 * the actor first appears, so a loaded save has it before the first swing.
 * Runtime only: no spec, no inspector row, never persisted — the record's
 * `equipped.hand` is the one truth it is derived from.
 */
export class EquippedHandComponent extends Component {
  constructor(
    public readonly itemId: string,
    public readonly reachTiles: number,
    public readonly swingMs: number,
    public readonly knockbackTiles: number,
  ) {
    super()
  }
}
