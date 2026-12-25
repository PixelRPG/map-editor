import { type ActionData, rawBlockBodies, rawBlockCondition } from '../types/data/ActionData.ts'
import { type Condition, conditionLeaves, isDraftCondition, isPersonCondition } from '../types/data/Condition.ts'
import type { ComponentData, EntityDefinition } from '../types/data/EntityDefinition.ts'
import type { GameProjectData } from '../types/data/GameProjectData.ts'
import type { MapData } from '../types/data/MapData.ts'
import { placementOwner, type UsageOwner } from './usage-owner.ts'

/** One place whose condition asks about somebody. */
export interface PersonUsage {
  /** Whom it asks about; `''` while nobody is picked. */
  readonly entityId: string
  /** The map holding the placement; `null` for a library definition, an item, a routine or a task. */
  readonly mapId: string | null
  readonly placementId: string | null
  readonly owner: UsageOwner
}

type Emit = (when: unknown) => void

function walkActions(actions: unknown, emit: Emit): void {
  if (!Array.isArray(actions)) return
  for (const raw of actions as (ActionData | null)[]) {
    if (raw == null || typeof raw !== 'object') continue
    emit(rawBlockCondition(raw))
    for (const body of rawBlockBodies(raw)) walkActions(body, emit)
  }
}

function walkComponents(components: readonly ComponentData[] | undefined, emit: Emit): void {
  for (const component of components ?? []) if (component?.type === 'actions') walkActions(component.actions, emit)
}

function walkDefinition(def: EntityDefinition | undefined, emit: Emit): void {
  walkComponents(def?.components, emit)
  for (const state of def?.states ?? []) {
    emit(state.when)
    walkComponents(state.components, emit)
  }
}

/** Every place in the project whose condition asks about a person, like `findFlagUsages` for flags. */
export function findPersonUsages(
  data: Pick<GameProjectData, 'entityLibrary' | 'items' | 'routines' | 'tasks'>,
  maps: readonly Pick<MapData, 'id' | 'objectPlacements'>[],
): PersonUsage[] {
  const out: PersonUsage[] = []
  const from =
    (owner: UsageOwner, mapId: string | null = null, placementId: string | null = null): Emit =>
    (when) => {
      if (!isDraftCondition(when)) return
      for (const leaf of conditionLeaves(when as Condition)) {
        if (isPersonCondition(leaf)) out.push({ entityId: leaf.entityId, mapId, placementId, owner })
      }
    }
  for (const def of data.entityLibrary ?? []) walkDefinition(def, from({ kind: 'thing', id: def.id }))
  for (const item of data.items ?? []) walkActions(item.use?.actions, from({ kind: 'item', id: item.id }))
  for (const routine of data.routines ?? []) walkActions(routine.actions, from({ kind: 'routine', id: routine.id }))
  for (const { id, showWhen, doneWhen } of data.tasks ?? []) {
    const emit = from({ kind: 'task', id })
    emit(showWhen)
    emit(doneWhen)
  }
  for (const map of maps) {
    for (const placement of map.objectPlacements ?? []) {
      const emit = from(placementOwner(placement), map.id, placement.id)
      walkDefinition(placement.inline, emit)
      walkComponents(placement.overrides?.components, emit)
    }
  }
  return out
}

/** The ids of everybody the project has: in the library, or made on a map for that one place. */
export function peopleOf(
  data: Pick<GameProjectData, 'entityLibrary'>,
  maps: readonly Pick<MapData, 'objectPlacements'>[],
): Set<string> {
  const inline = maps.flatMap(({ objectPlacements = [] }) => objectPlacements.flatMap(({ inline }) => inline ?? []))
  return new Set([...(data.entityLibrary ?? []), ...inline].map(({ id }) => id))
}
