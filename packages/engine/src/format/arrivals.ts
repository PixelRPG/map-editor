import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { type ActionData, rawBlockBodies } from '../types/data/ActionData.ts'
import type { ComponentData } from '../types/data/EntityDefinition.ts'
import type { GameProjectData } from '../types/data/GameProjectData.ts'
import type { MapData } from '../types/data/MapData.ts'

/** A cell somebody can arrive on, through a door or by an action of a list. */
export interface Arrival {
  /** The map and the cell it leads to. */
  mapId: string
  tileX: number
  tileY: number
  /** The thing that leads there; `null` for an item or a routine. */
  from: { mapId: string; placementId: string } | null
}

export type ArrivalPlace = Omit<Arrival, 'from'>

type RawTarget = { targetMapId?: unknown; targetTileX?: unknown; targetTileY?: unknown }

function* arrivalOf(raw: RawTarget, from: Arrival['from']): Generator<Arrival> {
  const { targetMapId, targetTileX, targetTileY } = raw
  if (typeof targetMapId !== 'string' || targetMapId === '') return
  if (typeof targetTileX !== 'number' || typeof targetTileY !== 'number') return
  yield { mapId: targetMapId, tileX: targetTileX, tileY: targetTileY, from }
}

function* ofActions(actions: unknown, from: Arrival['from']): Generator<Arrival> {
  if (!Array.isArray(actions)) return
  for (const raw of actions as (ActionData | null)[]) {
    if (raw?.type === 'teleport') yield* arrivalOf(raw, from)
    for (const body of rawBlockBodies(raw)) yield* ofActions(body, from)
  }
}

function* ofComponents(components: readonly ComponentData[] | undefined, from: Arrival['from']): Generator<Arrival> {
  for (const component of components ?? []) {
    if (component?.type === 'teleport') yield* arrivalOf(component as RawTarget, from)
    if (component?.type === 'actions') yield* ofActions(component.actions, from)
  }
}

/**
 * Every place in the game where somebody arrives. Of the library only what
 * stands on a map: a door nobody has put anywhere leads nobody.
 */
export function findArrivals(
  data: Pick<GameProjectData, 'entityLibrary' | 'items' | 'routines'>,
  maps: readonly Pick<MapData, 'id' | 'objectPlacements'>[],
): Arrival[] {
  const found: Arrival[] = []
  for (const item of data.items ?? []) found.push(...ofActions(item?.use?.actions, null))
  for (const routine of data.routines ?? []) found.push(...ofActions(routine?.actions, null))
  for (const map of maps) {
    for (const placement of map.objectPlacements ?? []) {
      const from = { mapId: map.id, placementId: placement.id }
      const thing = resolvePlacementDefinition(placement, data.entityLibrary ?? [])
      found.push(...ofComponents(thing?.components, from))
      for (const state of thing?.states ?? []) found.push(...ofComponents(state.components, from))
    }
  }
  return found
}

/**
 * `data` with its arrivals led elsewhere: `to` answers the new place of one, or `null` where it stays.
 * Takes anything that has things or steps in it, and gives back the same where nothing changed.
 */
export function withArrivals<T>(data: T, to: (at: ArrivalPlace) => ArrivalPlace | null): T {
  if (Array.isArray(data)) {
    const all = data.map((one) => withArrivals(one, to))
    return all.every((one, i) => one === data[i]) ? data : (all as T)
  }
  if (typeof data !== 'object' || data === null) return data
  const entries = Object.entries(data).map(([key, value]) => [key, withArrivals(value, to)] as const)
  const before = data as Record<string, unknown>
  const now = entries.every(([key, value]) => value === before[key]) ? data : (Object.fromEntries(entries) as T)
  const [at] = before.type === 'teleport' ? arrivalOf(before, null) : []
  const moved = at && to(at)
  return moved ? { ...now, targetMapId: moved.mapId, targetTileX: moved.tileX, targetTileY: moved.tileY } : now
}

/** What {@link waysInto} has to know about the project. */
export interface MapOrder {
  /** The map the game begins on. */
  startMapId: string | undefined
  /** All maps, in the order of the project. */
  mapIds: readonly string[]
}

/**
 * The arrivals on a map one would come in by, the likeliest first: from a map
 * the hero gets to without this one, then the others. A door back from a later
 * map one only gets to from here is none: it may lie behind all there is to do.
 */
export function waysInto(arrivals: readonly Arrival[], mapId: string, { startMapId, mapIds }: MapOrder): Arrival[] {
  const doors = arrivals.filter(({ mapId: to, from }) => to === mapId && from && from.mapId !== mapId)
  const early = startMapId && startMapId !== mapId ? mapsFrom(arrivals, startMapId, mapId) : new Set<string>()
  const beyond = mapsFrom(arrivals, mapId)
  const isEarly = ({ from }: Arrival) => !!from && early.has(from.mapId)
  const isWayBack = ({ from }: Arrival) =>
    !!from && beyond.has(from.mapId) && mapIds.indexOf(from.mapId) > mapIds.indexOf(mapId)
  return [...doors.filter(isEarly), ...doors.filter((door) => !isEarly(door) && !isWayBack(door))]
}

/** The maps doors lead to from this one, itself as well, without going through `except`. */
function mapsFrom(arrivals: readonly Arrival[], mapId: string, except?: string): Set<string> {
  const reached = new Set([mapId])
  // Grows while it is read.
  for (const id of reached) {
    for (const { from, mapId: to } of arrivals) if (from?.mapId === id && to !== except) reached.add(to)
  }
  return reached
}
