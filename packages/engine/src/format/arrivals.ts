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
