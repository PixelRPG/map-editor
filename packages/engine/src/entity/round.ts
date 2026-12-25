import type { NpcWaypoint } from '../components/index.ts'
import type { ComponentData } from '../types/data/index.ts'
import { isWaypoint } from './specs/npc-route.ts'

/**
 * A round, as data: who walks one, and where its stops are.
 *
 * The stops are tiles of one map, so they are drawn onto the placement
 * (its overrides) and never onto the kind of thing. Stops a kind carries
 * itself are walked by every placement that has none of its own.
 */

const ROUTE = 'npc-route'

/** Whether somebody made of `components` is meant to walk a round. An enemy says so itself, whatever its route says. */
export function walksRound(components: readonly ComponentData[]): boolean {
  const hostile = components.find((c) => c.type === 'hostile')
  if (hostile) return hostile.behaviour === 'patrol'
  return components.find((c) => c.type === ROUTE)?.behavior === 'route'
}

/** Whether somebody made of `components` runs after the hero. An enemy that says nothing about it does. */
export function chasesHero(components: readonly ComponentData[]): boolean {
  const hostile = components.find((c) => c.type === 'hostile')
  return hostile !== undefined && hostile.behaviour !== 'patrol' && hostile.behaviour !== 'stationary'
}

/** The stops in `components`, in the order they are walked. */
export function roundStops(components: readonly ComponentData[]): NpcWaypoint[] {
  const waypoints = components.find((c) => c.type === ROUTE)?.waypoints
  return Array.isArray(waypoints) ? waypoints.filter(isWaypoint) : []
}

/** `components` with these stops; everything else in them stays as it is. */
export function withRoundStops(components: readonly ComponentData[], stops: readonly NpcWaypoint[]): ComponentData[] {
  const waypoints = stops.map(({ tileX, tileY }) => ({ tileX, tileY }))
  if (!components.some((c) => c.type === ROUTE)) return [...components, { type: ROUTE, waypoints }]
  return components.map((c) => (c.type === ROUTE ? { ...c, waypoints } : c))
}

/** The place a stop was just taken from; the next one goes there. */
export interface StopGap {
  readonly index: number
  /** The stops that were left. Anything else by now (an undo, a peer) and the place means nothing. */
  readonly left: readonly NpcWaypoint[]
}

/**
 * What a tap on `tile` makes of `stops`: a stop there goes, otherwise one
 * comes. It comes last, except right after one was taken away: then it takes
 * that one's place. So a stop is moved with two taps, and no drag.
 */
export function tapStop(
  stops: readonly NpcWaypoint[],
  tile: NpcWaypoint,
  gap: StopGap | null = null,
): { stops: NpcWaypoint[]; gap: StopGap | null } {
  const at = stops.findIndex((stop) => isSame(stop, tile))
  if (at >= 0) {
    const left = stops.filter((stop) => !isSame(stop, tile))
    return { stops: left, gap: { index: at, left } }
  }
  const next = [...stops]
  const known = gap && gap.left.length === stops.length && gap.left.every((stop, i) => isSame(stop, stops[i]))
  next.splice(known ? gap.index : next.length, 0, { tileX: tile.tileX, tileY: tile.tileY })
  return { stops: next, gap: null }
}

function isSame(a: NpcWaypoint, b: NpcWaypoint): boolean {
  return a.tileX === b.tileX && a.tileY === b.tileY
}
