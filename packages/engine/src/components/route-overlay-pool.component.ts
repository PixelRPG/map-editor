import type { Actor } from 'excalibur'
import { Component } from 'excalibur'
import type { NpcWaypoint } from './npc-route.component.ts'

/** The overlay actors drawn for one patrol, sight or walk, and what they were drawn from. */
export interface RouteOverlayEntry {
  /** Line pieces and markers; killed together. */
  actors: Actor[]
  /** `null` for a way that is drawn for nobody on this map. */
  target: Actor | null
  /**
   * What the pieces were built from; a different value means they are stale. A
   * patrol holds its waypoint array, a sight its tiles, a walk its path in text.
   */
  drawnFrom: readonly NpcWaypoint[] | number | string
}

/**
 * Scene-attached pool of `RouteOverlaySystem` overlay actors, keyed by
 * placement id (a walk's key is prefixed, see `services/route-overlay.ts`). Same shape and lifetime as
 * {@link SelectionHighlightPoolComponent}: it dies with the scene.
 */
export class RouteOverlayPoolComponent extends Component {
  public readonly pool = new Map<string, RouteOverlayEntry>()
}
