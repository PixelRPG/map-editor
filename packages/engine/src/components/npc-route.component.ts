import { Component } from 'excalibur'
import type { Facing } from '../types/data/index.ts'

/** Tile-grid waypoint for an NPC patrol route. */
export interface NpcWaypoint {
  tileX: number
  tileY: number
}

/** How a person moves while a run is on. */
export type NpcBehavior = 'still' | 'wander' | 'route' | 'follow'

/** Every {@link NpcBehavior}, in the order the editor lists them. */
export const NPC_BEHAVIORS: readonly NpcBehavior[] = ['still', 'wander', 'route', 'follow']

/**
 * Patrol route + initial facing for an entity that walks a fixed path.
 *
 * Split out of the old `NpcComponent` so each component maps 1:1 to a
 * registry spec. Pure data: the cursor into the route (which waypoint is
 * next) lives on the walking system's own runtime component, so this one
 * stays serialisable.
 *
 * Two readers share this one shape: `HostileAiSystem` walks the waypoints
 * of a `patrol` enemy, and `NpcMovementSystem` moves everyone else
 * according to `behavior`. A hostile's behaviour lives on `hostile`, so
 * `NpcMovementSystem` leaves it alone whatever this says.
 */
export class NpcRouteComponent extends Component {
  constructor(
    public waypoints: NpcWaypoint[] = [],
    /** How they stand until they first walk or turn (`entity/placement-graphic.ts`). */
    public facing?: Facing,
    /** `still` is the default: data that predates the field keeps standing where it was placed. */
    public behavior: NpcBehavior = 'still',
    /** Looks at a hero who comes near (`LookUpSystem`). Data that predates the field does not. */
    public looksUp = false,
  ) {
    super()
  }
}
