import { Component } from 'excalibur'
import { newGait } from '../utils/gait.ts'

/**
 * One hostile's live AI state: where it is along its patrol, when it may
 * next land a contact hit, the movement speed resolved once at first
 * sight, where it stood a frame ago and whether it is getting anywhere.
 *
 * Attached by {@link HostileAiSystem} the first time it sees a hostile,
 * for the same reason {@link StatsRuntimeComponent} exists: the authored
 * {@link HostileComponent} must stay a clean serialisable shape, so the
 * per-entity cursor the AI advances lives beside it rather than in it —
 * and, because it lives on the entity, the system itself stays stateless.
 */
export class HostileRuntimeComponent extends Component {
  constructor(
    /** Where it stood when the last frame ended; what it moved since then is checked against the map. */
    public readonly last: { x: number; y: number },
    /** Speed in px/sec, resolved from `movement` (or the fallback) once. */
    public readonly speedPxPerSec: number,
    /** Index into `NpcRouteComponent.waypoints` while patrolling. */
    public waypointIndex = 0,
    /** Session clock reading before which no further contact hit lands. */
    public nextAttackAtMs = 0,
  ) {
    super()
  }

  /** Which way it looks and whether its feet move, from the way it really went. */
  public readonly gait = newGait()
  /** Whether it stays out of water; `null` = not looked up for the tile it is on. */
  public ashore: boolean | null = null
  /** It stands on a hero's tile and blocks none, so that they can always walk away from it. */
  public yields = false
  /** What it was walking to when it last came closer, how near it was then, and when that was. */
  public goalX = Number.POSITIVE_INFINITY
  public goalY = Number.POSITIVE_INFINITY
  public closestPx = Number.POSITIVE_INFINITY
  public closerAtMs = 0
  /** A chaser that could not get to the hero and walks back to where it was placed. */
  public goesHome = false
}
