import {
  type ActionData,
  type ComponentData,
  type EntityDefinition,
  type MapData,
  placementOwner,
} from '@pixelrpg/engine'

import type { UsageOwnersInput, UsagePlace } from './usage-owner.model.ts'

/** What somebody has for itself: its components, states and all, and the action lists in them. */
export interface OwnLists {
  readonly place: UsagePlace
  readonly components: readonly ComponentData[]
  readonly lists: readonly ActionData[][]
}

/** Every thing, item, routine and changed thing on a map, with the lists of its own. */
export function* ownLists({ project, maps }: UsageOwnersInput): Iterable<OwnLists> {
  const nowhere = { mapId: null, placementId: null }
  for (const def of project.entityLibrary ?? []) {
    yield { place: { ...nowhere, owner: { kind: 'thing', id: def.id } }, ...withLists(componentsOf(def)) }
  }
  for (const { id, use } of project.items ?? []) {
    yield { place: { ...nowhere, owner: { kind: 'item', id } }, components: [], lists: use ? [use.actions] : [] }
  }
  for (const { id, actions } of project.routines ?? []) {
    yield { place: { ...nowhere, owner: { kind: 'routine', id } }, components: [], lists: [actions] }
  }
  for (const map of maps) yield* listsOnMap(map)
}

function* listsOnMap({ id: mapId, objectPlacements = [] }: MapData): Iterable<OwnLists> {
  for (const placement of objectPlacements) {
    const { inline, overrides } = placement
    const components = [...(inline ? componentsOf(inline) : []), ...(overrides?.components ?? [])]
    yield { place: { mapId, placementId: placement.id, owner: placementOwner(placement) }, ...withLists(components) }
  }
}

export const componentsOf = ({ components, states = [] }: EntityDefinition): ComponentData[] =>
  [components, ...states.map((state) => state.components)].flat()

export const withLists = (components: readonly ComponentData[]): Pick<OwnLists, 'components' | 'lists'> => ({
  components,
  lists: components.flatMap(({ type, actions }) =>
    type === 'actions' && Array.isArray(actions) ? [actions as ActionData[]] : [],
  ),
})
