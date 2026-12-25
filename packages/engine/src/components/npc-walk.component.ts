import { Component } from 'excalibur'

/**
 * One walking person's live state: where it stays near, how far its seeded
 * stream has run, whether it is mid-step and where that step ends.
 *
 * Attached by `NpcMovementSystem` the first time it sees a person in a run,
 * for the same reason {@link HostileRuntimeComponent} exists: the authored
 * `npc-route` stays a clean serialisable shape and the system stays
 * stateless. Runtime only — never saved, dropped when the run stops.
 */
export class NpcWalkComponent extends Component {
  /** Direction index of the current step (see `utils/npc-walk.ts`). */
  public dir = 0
  /** Decisions made so far; with `seed` it fixes every wander choice. */
  public step = 0
  /** Next `npc-route` waypoint to walk to. */
  public waypointIndex = 0
  /** Decisions in a row that found no free tile. */
  public blocked = 0
  /** Milliseconds left before the next decision. */
  public waitMs = 0
  /** Rest after the current step lands (wander only). */
  public pauseMs = 0
  public moving = false
  /** Its own list is running, a talk as a rule, and it has stopped for that. */
  public held = false
  /** A scene led it here and is not over yet; it stays where it was put until then. */
  public staged = false
  /** Centre of the tile the current step ends on, in world pixels. */
  public targetX = 0
  public targetY = 0

  constructor(
    /** A wanderer stays near this tile: where it first walked from, or where a move route left it. */
    public leashTileX: number,
    public leashTileY: number,
    /** From the placement id, so every peer's person draws the same stream. */
    public readonly seed: number,
    public readonly speedPxPerSec: number,
  ) {
    super()
  }
}
