import type { Actor } from 'excalibur'
import { Component } from 'excalibur'
import type { NpcWaypoint } from './npc-route.component.ts'

/** The overlay actors drawn for one selected person, and what they were drawn from. */
export interface RouteOverlayEntry {
  /** Dots and line pieces; killed together when the route changes or the person is deselected. */
  actors: Actor[]
  target: Actor
  /** The waypoint array the pieces were built from — a different one means the route was edited. */
  waypoints: readonly NpcWaypoint[]
}

/**
 * Scene-attached pool of `RouteOverlaySystem` overlay actors, keyed by
 * placement id. Same shape and lifetime as
 * {@link SelectionHighlightPoolComponent}: it dies with the scene.
 */
export class RouteOverlayPoolComponent extends Component {
  public readonly pool = new Map<string, RouteOverlayEntry>()
}
