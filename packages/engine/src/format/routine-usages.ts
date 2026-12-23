import { type ActionData, rawNamedBodies } from '../types/data/ActionData.ts'
import type { ComponentData, EntityDefinition } from '../types/data/EntityDefinition.ts'
import type { GameProjectData } from '../types/data/GameProjectData.ts'
import type { MapData } from '../types/data/MapData.ts'
import { placementOwner, type UsageOwner } from './usage-owner.ts'

/**
 * "Where is this routine called?" — one pure pass over a project that
 * lists every `call-routine`, so the editor can show the list and refuse
 * to remove a routine something still calls. This is the single source of
 * truth: the removal check and a "Used in" list both read it.
 */

/** One step into a block: its action id, and which of its lists (`then`, `otherwise`, `actions`, an answer's id). */
export interface ActionPathStep {
  readonly action: string
  readonly body: string
}

/** One `call-routine` that names one routine. */
export interface RoutineUsage {
  routineId: string
  /** The map holding the placement; `null` for a library definition, an item or a routine. */
  mapId: string | null
  /** The placement; `null` for a library definition, an item or a routine. */
  placementId: string | null
  /** The thing, item or routine whose list calls it. A routine that calls itself is its own owner. */
  owner: UsageOwner
  /** Index into the definition's `states`; `null` for the base components (or an override). */
  stateIndex: number | null
  /** The blocks from the owner's own list down to the one holding the call; `[]` = the own list. */
  path: readonly ActionPathStep[]
  /** The id of the `call-routine` action itself. */
  actionId: string
}

type Place = Omit<RoutineUsage, 'routineId' | 'path' | 'actionId'>
type Visit = (usage: RoutineUsage) => void

function walkActions(actions: unknown, place: Place, visit: Visit, path: readonly ActionPathStep[] = []): void {
  if (!Array.isArray(actions)) return
  for (const raw of actions as (ActionData | null)[]) {
    if (raw == null || typeof raw !== 'object') continue
    if (raw.type === 'call-routine' && typeof raw.routineId === 'string' && raw.routineId.length > 0) {
      visit({ ...place, routineId: raw.routineId, path, actionId: raw.id })
    }
    for (const { body, list } of rawNamedBodies(raw)) {
      walkActions(list, place, visit, [...path, { action: raw.id, body }])
    }
  }
}

function walkComponents(components: readonly ComponentData[] | undefined, place: Place, visit: Visit): void {
  for (const component of components ?? []) {
    if (component?.type === 'actions') walkActions(component.actions, place, visit)
  }
}

function walkDefinition(def: EntityDefinition | undefined, place: Place, visit: Visit): void {
  if (!def) return
  walkComponents(def.components, place, visit)
  def.states?.forEach((state, stateIndex) => {
    walkComponents(state.components, { ...place, stateIndex }, visit)
  })
}

/**
 * Every routine call in the project, grouped by routine id (in the order
 * found: library definitions, items in use, routines, then each map's
 * placements). Routines nothing calls are absent from the result, and so
 * is a call nobody picked a routine for yet.
 */
export function findRoutineUsages(
  data: Pick<GameProjectData, 'entityLibrary' | 'items' | 'routines'>,
  maps: readonly Pick<MapData, 'id' | 'objectPlacements'>[],
): Map<string, RoutineUsage[]> {
  const out = new Map<string, RoutineUsage[]>()
  const visit: Visit = (usage) => {
    const list = out.get(usage.routineId) ?? []
    list.push(usage)
    out.set(usage.routineId, list)
  }
  const inProject = (owner: UsageOwner): Place => ({ mapId: null, placementId: null, owner, stateIndex: null })

  for (const def of data.entityLibrary ?? []) walkDefinition(def, inProject({ kind: 'thing', id: def.id }), visit)
  for (const item of data.items ?? []) walkActions(item?.use?.actions, inProject({ kind: 'item', id: item.id }), visit)
  for (const routine of data.routines ?? []) {
    walkActions(routine?.actions, inProject({ kind: 'routine', id: routine.id }), visit)
  }
  for (const map of maps) {
    for (const placement of map.objectPlacements ?? []) {
      const place: Place = {
        mapId: map.id,
        placementId: placement.id,
        owner: placementOwner(placement),
        stateIndex: null,
      }
      walkDefinition(placement.inline, place, visit)
      walkComponents(placement.overrides?.components, place, visit)
    }
  }
  return out
}
