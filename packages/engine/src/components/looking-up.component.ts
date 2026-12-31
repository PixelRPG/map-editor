import { Component } from 'excalibur'
import type { Facing } from '../types/data/index.ts'

/** How long somebody on their way stops to look, before they go on. */
export const WALKER_LOOKS_MS = 1200

/**
 * Somebody looks at a hero who came near (`npc-route.looksUp`). On them only
 * while they do, so a map where nobody is near anybody has none of these.
 *
 * Runtime only: `LookUpSystem` puts it on and takes it off, and
 * `NpcMovementSystem` lets a walker stand for {@link holdMs}.
 */
export class LookingUpComponent extends Component {
  /** How long the hero has been gone. */
  public awayMs = 0
  /** What is left of a walker's stop. Nobody counts it for a person who stands anyway. */
  public holdMs = WALKER_LOOKS_MS

  constructor(
    /** Whose hero they look at: the first who came, or whoever speaks to them. */
    public playerId: string,
    /** Where they looked before, and look again when the hero is gone. */
    public readonly before: Facing,
    /** Where they stood then. Somebody who has walked on since does not look back. */
    public readonly tileX: number,
    public readonly tileY: number,
  ) {
    super()
  }
}
