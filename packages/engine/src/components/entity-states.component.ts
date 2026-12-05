import { Component } from 'excalibur'
import type { ComponentData, EntityState } from '../types/data/EntityDefinition.ts'

/**
 * A spawned entity's own conditional states, attached by the spawn
 * pipeline when its definition declares any (`EntityDefinition.states`).
 *
 * Carries the authored states, the BASE composition (what the thing is
 * with no state active — a revert rebuilds from it rather than from a
 * snapshot) and the id of the state {@link StateSystem} last applied.
 * `activeStateId === null` means "base"; `seenRevision` is the save
 * record's revision this entity last resolved against, `-1` until it
 * has — so a fresh entity resolves once even when it resolves to base.
 *
 * The data half lives in the definition and round-trips through JSON;
 * this is the runtime half — the same split as
 * `TriggerComponent` / `TriggerFiredComponent`.
 */
export class EntityStatesComponent extends Component {
  /** Id of the currently applied state, or `null` for the base composition. */
  public activeStateId: string | null = null
  /** The save-record revision {@link StateSystem} last resolved this entity at. */
  public seenRevision = -1

  constructor(
    public readonly states: readonly EntityState[],
    public readonly baseComponents: readonly ComponentData[],
  ) {
    super()
  }
}
