import { Component } from 'excalibur'

/**
 * The **authored** stat block — pure serialisable data, built from the
 * `stats` component spec at spawn and never mutated at runtime.
 *
 * Live values live next door in {@link StatsRuntimeComponent}, the same
 * split as {@link TriggerComponent} / {@link TriggerFiredComponent}: a
 * playthrough that drops the hero to 1 hp must not rewrite the entity's
 * definition, and re-entering Play must be able to restore the authored
 * numbers without re-reading the project file.
 *
 * `hp` is the STARTING hit points (defaulting to `maxHp` when the author
 * left it alone), not the current ones — ask the runtime component for
 * those.
 */
export class StatsComponent extends Component {
  /**
   * What the equipped gear adds right now, summed by `StatsSystem` on
   * `EQUIPMENT_CHANGED` and nothing else. Derived, never authored: it is
   * zeroed and re-summed every time the live block is seeded, and
   * `maxHp` here is the part already folded into the live maximum.
   */
  public readonly gear = { attack: 0, defense: 0, maxHp: 0 }

  constructor(
    public readonly maxHp: number,
    public readonly hp: number,
    public readonly baseAttack: number,
    public readonly baseDefense: number,
    public readonly level: number,
    public readonly exp: number,
    public readonly expToNext: number,
  ) {
    super()
  }

  /** The authored attack plus what the equipped gear adds; what a swing reads. */
  public get attack(): number {
    return Math.max(0, this.baseAttack + this.gear.attack)
  }

  /** The authored defense plus what the equipped gear adds; what a hit is reduced by. */
  public get defense(): number {
    return Math.max(0, this.baseDefense + this.gear.defense)
  }
}
