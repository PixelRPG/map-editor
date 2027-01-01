import { type CollisionType, Component } from 'excalibur'
import { MOVE_ROUTE_MAX_MS, type MoveStep } from '../types/data/move-route.ts'

let nextRouteId = 1

/**
 * "This actor is being walked by a script." While it is there,
 * `MoveRouteSystem` is the only one that moves the actor: people, hostiles
 * and the hero's input all yield to it. Its presence is the whole claim,
 * there is no second flag. Who yields, and every way it ends, is listed in
 * `docs/concepts/game-systems.md` § Who moves an actor.
 *
 * Attach it with `startMoveRoute` (`services/move-route.ts`), never by hand.
 *
 * Runtime only: it has no `ComponentSpec`, so it is never written to a map,
 * to the save record or over the wire.
 */
export class MoveRouteComponent extends Component {
  static readonly isUnderway = true

  /** Names this one route in `MOVE_ROUTE_FINISHED`. Unique in this process, never persisted or sent. */
  public readonly id = nextRouteId++
  /** The step to take next. */
  public stepIndex = 0
  /** Tiles the current `walk` step still has to claim. */
  public tilesLeft = 0
  /** Game time left until the current tile or pause is over; at or below 0 = decide. */
  public legMs = 0
  /** What the route may still spend of {@link MOVE_ROUTE_MAX_MS}. */
  public leftMs = MOVE_ROUTE_MAX_MS
  /** Whether the current leg is a walk, as opposed to a pause. */
  public walking = false
  /** Set the moment the route is over, so its end is announced once. */
  public over = false
  /** Where the actor's centre goes on the current leg, and how fast (px, px/s). */
  public targetX = 0
  public targetY = 0
  public velX = 0
  public velY = 0
  /** What the body collided as before the route took it over. */
  public collisionType: CollisionType | null = null

  constructor(
    public readonly steps: readonly MoveStep[],
    public readonly throughWalls: boolean,
    /** The tile the actor stands on, or the one it is walking to. */
    public tileX: number,
    public tileY: number,
    /** Whose scene it is: their hero alone stops the walk. `null` = every hero does. */
    public readonly starter: string | null = null,
  ) {
    super()
  }
}
