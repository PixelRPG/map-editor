import { type ActionData, rawBlockBodies, rawBlockCondition } from '../types/data/ActionData.ts'
import type { ComponentData, EntityDefinition } from '../types/data/EntityDefinition.ts'
import type { GameProjectData } from '../types/data/GameProjectData.ts'
import type { MapData } from '../types/data/MapData.ts'
import { placementOwner, type UsageOwner } from './usage-owner.ts'

/**
 * "Where is this flag used?" — one pure pass over a project that lists
 * every place a flag is read or written, so the editor can show the list
 * and refuse to remove a flag something still names. This is the single
 * source of truth: the removal check and the "Used in" list both read it.
 */

/** How a place touches the flag: a condition reads it, an action writes it. */
export type FlagAccess = 'read' | 'write'

/** Which piece of data names the flag. */
export type FlagUsageVia = 'condition' | 'set-flag' | 'change-counter'

/** One place that reads or writes one flag. */
export interface FlagUsage {
  flagId: string
  access: FlagAccess
  via: FlagUsageVia
  /** The map holding the placement; `null` for a library definition. */
  mapId: string | null
  /** The placement; `null` for a library definition. */
  placementId: string | null
  /** The thing, item, routine or task whose data names it. */
  owner: UsageOwner
  /** Index into the definition's `states`; `null` for the base components (or an override). */
  stateIndex: number | null
  /**
   * Index of the action in its `actions` list (an action nested in a
   * block body reports the block's own index); `null` for a state's
   * `when`, which belongs to no action. An `if`'s condition reports the
   * `if`.
   */
  actionIndex: number | null
}

type Emit = (
  flagId: string,
  access: FlagAccess,
  via: FlagUsageVia,
  stateIndex: number | null,
  actionIndex: number | null,
) => void

function walkActions(actions: unknown, stateIndex: number | null, emit: Emit, outerIndex: number | null): void {
  if (!Array.isArray(actions)) return
  actions.forEach((raw: ActionData | null, i) => {
    if (raw == null || typeof raw !== 'object') return
    const index = outerIndex ?? i
    if (raw.type === 'set-flag' && typeof raw.flag === 'string') emit(raw.flag, 'write', 'set-flag', stateIndex, index)
    else if (raw.type === 'change-counter' && typeof raw.flag === 'string') {
      emit(raw.flag, 'write', 'change-counter', stateIndex, index)
    }
    // An `if` reads flags the same way a state's `when` does, so removing
    // a flag only a block asks about has to be refused just as loudly.
    walkCondition(rawBlockCondition(raw), stateIndex, emit, index)
    for (const body of rawBlockBodies(raw)) walkActions(body, stateIndex, emit, index)
  })
}

function walkComponents(components: readonly ComponentData[] | undefined, stateIndex: number | null, emit: Emit): void {
  for (const component of components ?? []) {
    if (component?.type === 'actions') {
      walkActions((component as { actions?: unknown }).actions, stateIndex, emit, null)
    } else if (component?.type === 'presence') walkCondition(component.when, stateIndex, emit)
  }
}

/**
 * The shorthand, each typed leaf, and the leaves inside all / any / not.
 * `actionIndex` is the `if` block that asks, or `null` for a state's own
 * `when`.
 */
function walkCondition(when: unknown, stateIndex: number | null, emit: Emit, actionIndex: number | null = null): void {
  if (when == null || typeof when !== 'object') return
  const c = when as { type?: unknown; of?: unknown; flag?: unknown }
  if (c.type === 'all' || c.type === 'any') {
    if (Array.isArray(c.of)) for (const leaf of c.of) walkCondition(leaf, stateIndex, emit, actionIndex)
    return
  }
  if (c.type === 'not') {
    walkCondition(c.of, stateIndex, emit, actionIndex)
    return
  }
  if (typeof c.flag === 'string') emit(c.flag, 'read', 'condition', stateIndex, actionIndex)
}

function walkDefinition(def: EntityDefinition | undefined, emit: Emit): void {
  if (!def) return
  walkComponents(def.components, null, emit)
  def.states?.forEach((state, i) => {
    walkCondition(state.when, i, emit)
    walkComponents(state.components, i, emit)
  })
}

/**
 * Every flag usage in the project, grouped by flag id (in the order found:
 * library definitions, items in use, routines, tasks, then each map's placements). Flags nothing
 * names are absent from the result.
 */
export function findFlagUsages(
  data: Pick<GameProjectData, 'entityLibrary' | 'items' | 'routines' | 'tasks'>,
  maps: readonly Pick<MapData, 'id' | 'objectPlacements'>[],
): Map<string, FlagUsage[]> {
  const out = new Map<string, FlagUsage[]>()
  const collector =
    (mapId: string | null, placementId: string | null, owner: UsageOwner): Emit =>
    (flagId, access, via, stateIndex, actionIndex) => {
      if (flagId.length === 0) return
      const list = out.get(flagId) ?? []
      list.push({
        flagId,
        access,
        via,
        mapId,
        placementId,
        owner,
        stateIndex,
        actionIndex,
      })
      out.set(flagId, list)
    }

  for (const def of data.entityLibrary ?? []) walkDefinition(def, collector(null, null, { kind: 'thing', id: def.id }))
  for (const item of data.items ?? []) {
    walkActions(item?.use?.actions, null, collector(null, null, { kind: 'item', id: item.id }), null)
  }
  for (const routine of data.routines ?? []) {
    walkActions(routine?.actions, null, collector(null, null, { kind: 'routine', id: routine.id }), null)
  }
  for (const task of data.tasks ?? []) {
    const emit = collector(null, null, { kind: 'task', id: task.id })
    walkCondition(task.showWhen, null, emit)
    walkCondition(task.doneWhen, null, emit)
  }
  for (const map of maps) {
    for (const placement of map.objectPlacements ?? []) {
      const emit = collector(map.id, placement.id, placementOwner(placement))
      walkDefinition(placement.inline, emit)
      walkComponents(placement.overrides?.components, null, emit)
    }
  }
  return out
}
