import { type ActionData, rawBlockBodies, rawBlockCondition } from '../types/data/ActionData.ts'
import type { ComponentData, EntityDefinition } from '../types/data/EntityDefinition.ts'
import type { GameProjectData } from '../types/data/GameProjectData.ts'
import type { MapData } from '../types/data/MapData.ts'
import { ITEM_SLOTS, type SlotId } from '../types/data/slots.ts'
import { placementOwner, type UsageOwner } from './usage-owner.ts'

/**
 * "Where is this item used?" — one pure pass over a project that lists
 * every place an item id is named, so the editor can show the list and
 * refuse to remove an item something still names. This is the single
 * source of truth: the removal check, the "Used in" list and the
 * migration that adopts old free-text ids all read the same walk.
 */

/** Which piece of data names the item. */
export type ItemUsageVia =
  | 'item-component'
  | 'hostile-drop'
  | 'inside'
  | 'outfit'
  | 'shop'
  | 'give-item'
  | 'take-item'
  | 'equip'
  | 'has-item'

/** One place that names one item. */
export interface ItemUsage {
  itemId: string
  via: ItemUsageVia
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
   * block body reports the block's own index); `null` when no action
   * names it. An `if`'s `has-item` leaf reports the `if`.
   */
  actionIndex: number | null
}

/** A live reference: `holder[key]` is the id as authored, so a caller may rewrite it. */
export interface ItemRef extends Omit<ItemUsage, 'itemId'> {
  readonly holder: Record<string, unknown>
  readonly key: 'itemId' | 'dropItemId' | SlotId
  /** The id as it stands now. */
  readonly itemId: string
}

type Visit = (ref: ItemRef) => void
type Where = Pick<ItemUsage, 'mapId' | 'placementId' | 'owner'>

function emit(
  visit: Visit,
  where: Where,
  via: ItemUsageVia,
  holder: Record<string, unknown>,
  key: ItemRef['key'],
  stateIndex: number | null,
  actionIndex: number | null,
): void {
  const id = holder[key]
  if (typeof id !== 'string' || id.length === 0) return
  visit({ ...where, via, holder, key, itemId: id, stateIndex, actionIndex })
}

function walkActions(
  actions: unknown,
  visit: Visit,
  where: Where,
  stateIndex: number | null,
  outerIndex: number | null,
): void {
  if (!Array.isArray(actions)) return
  actions.forEach((raw: ActionData | null, i) => {
    if (raw == null || typeof raw !== 'object') return
    const index = outerIndex ?? i
    if (raw.type === 'give-item' || raw.type === 'take-item' || raw.type === 'equip')
      emit(visit, where, raw.type, raw, 'itemId', stateIndex, index)
    // A `has-item` leaf inside an `if` names an item as much as one in a
    // state's `when` does, so removal has to see it too.
    walkCondition(rawBlockCondition(raw), visit, where, stateIndex, index)
    for (const body of rawBlockBodies(raw)) walkActions(body, visit, where, stateIndex, index)
  })
}

function walkComponents(
  components: readonly ComponentData[] | undefined,
  visit: Visit,
  where: Where,
  stateIndex: number | null,
): void {
  for (const component of components ?? []) {
    if (component == null || typeof component !== 'object') continue
    if (component.type === 'item') emit(visit, where, 'item-component', component, 'itemId', stateIndex, null)
    else if (component.type === 'carriable') emit(visit, where, 'inside', component, 'dropItemId', stateIndex, null)
    else if (component.type === 'hostile') emit(visit, where, 'hostile-drop', component, 'dropItemId', stateIndex, null)
    else if (component.type === 'outfit') {
      for (const slot of ITEM_SLOTS) emit(visit, where, 'outfit', component, slot, stateIndex, null)
    } else if (component.type === 'shop' && Array.isArray(component.stock)) {
      for (const line of component.stock) if (line) emit(visit, where, 'shop', line, 'itemId', stateIndex, null)
    } else if (component.type === 'actions') walkActions(component.actions, visit, where, stateIndex, null)
    else if (component.type === 'presence') walkCondition(component.when, visit, where, stateIndex)
  }
}

/**
 * Each typed leaf, and the leaves inside all / any / not. `actionIndex`
 * is the `if` block that asks, or `null` for a state's own `when`.
 */
function walkCondition(
  when: unknown,
  visit: Visit,
  where: Where,
  stateIndex: number | null,
  actionIndex: number | null = null,
): void {
  if (when == null || typeof when !== 'object') return
  const c = when as { type?: unknown; of?: unknown }
  if (c.type === 'all' || c.type === 'any') {
    if (Array.isArray(c.of)) for (const leaf of c.of) walkCondition(leaf, visit, where, stateIndex, actionIndex)
    return
  }
  if (c.type === 'not') {
    walkCondition(c.of, visit, where, stateIndex, actionIndex)
    return
  }
  if (c.type === 'has-item') {
    emit(visit, where, 'has-item', when as Record<string, unknown>, 'itemId', stateIndex, actionIndex)
  }
}

function walkDefinition(def: EntityDefinition | undefined, visit: Visit, where: Where): void {
  if (!def) return
  walkComponents(def.components, visit, where, null)
  def.states?.forEach((state, i) => {
    walkCondition(state.when, visit, where, i)
    walkComponents(state.components, visit, where, i)
  })
}

/**
 * Visit every item reference in the project, library definitions first,
 * then each map's placements. The visited object is live (`holder[key]`),
 * which is what lets the migration rewrite an id in place.
 */
export function visitItemRefs(
  data: Pick<GameProjectData, 'entityLibrary' | 'items' | 'routines' | 'tasks'>,
  maps: readonly Pick<MapData, 'id' | 'objectPlacements'>[],
  visit: Visit,
): void {
  for (const def of data.entityLibrary ?? []) {
    walkDefinition(def, visit, { mapId: null, placementId: null, owner: { kind: 'thing', id: def.id } })
  }
  // What an item does when used may give or take items too.
  for (const item of data.items ?? []) {
    const where: Where = { mapId: null, placementId: null, owner: { kind: 'item', id: item.id } }
    walkActions(item?.use?.actions, visit, where, null, null)
  }
  for (const routine of data.routines ?? []) {
    const where: Where = { mapId: null, placementId: null, owner: { kind: 'routine', id: routine.id } }
    walkActions(routine?.actions, visit, where, null, null)
  }
  for (const task of data.tasks ?? []) {
    const where: Where = { mapId: null, placementId: null, owner: { kind: 'task', id: task.id } }
    walkCondition(task.showWhen, visit, where, null)
    walkCondition(task.doneWhen, visit, where, null)
  }
  for (const map of maps) {
    for (const placement of map.objectPlacements ?? []) {
      const where: Where = { mapId: map.id, placementId: placement.id, owner: placementOwner(placement) }
      walkDefinition(placement.inline, visit, where)
      walkComponents(placement.overrides?.components, visit, where, null)
    }
  }
}

/**
 * Every item usage in the project, grouped by item id (in the order
 * found). Items nothing names are absent from the result.
 */
export function findItemUsages(
  data: Pick<GameProjectData, 'entityLibrary' | 'items' | 'routines' | 'tasks'>,
  maps: readonly Pick<MapData, 'id' | 'objectPlacements'>[],
): Map<string, ItemUsage[]> {
  const out = new Map<string, ItemUsage[]>()
  visitItemRefs(data, maps, (ref) => {
    const list = out.get(ref.itemId) ?? []
    list.push({
      itemId: ref.itemId,
      via: ref.via,
      mapId: ref.mapId,
      placementId: ref.placementId,
      owner: ref.owner,
      stateIndex: ref.stateIndex,
      actionIndex: ref.actionIndex,
    })
    out.set(ref.itemId, list)
  })
  return out
}
