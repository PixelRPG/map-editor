import {
  type ActionData,
  blockBodies,
  type ComponentData,
  endBefore,
  type EntityDefinition,
  type MapData,
  placementOwner,
  routineEndsIn,
} from '@pixelrpg/engine'

import type { CheckupLink } from './game-checkup.model.ts'
import { type UsageOwnerRow, type UsageOwnersInput, type UsagePlace, usageOwnerLookup } from './usage-owner.model.ts'

/** Who has a list with a step that never happens, and where to change it. */
export interface NeverHappens {
  readonly owner: Pick<UsageOwnerRow, 'ownerKind' | 'ownerName'>
  readonly link: CheckupLink | null
}

/**
 * Everybody whose list goes on behind a step that takes the hero away or ends
 * the game, each once. Not for "Stop here": that step says what it does, and
 * putting it in front of others is a way to keep them for later.
 */
export function neverHappens(input: UsageOwnersInput): NeverHappens[] {
  const routineEnds = routineEndsIn(input.project.routines ?? [])
  const isCutOff = (list: readonly ActionData[]): boolean =>
    list.some((action, index) => {
      const end = endBefore(list, index, routineEnds)
      return (end && end.type !== 'stop') || blockBodies(action).some(isCutOff)
    })
  const ownerOf = usageOwnerLookup(input)
  return [...ownLists(input)]
    .filter(({ lists }) => lists.some(isCutOff))
    .map(({ place }) => {
      const { ownerKind, ownerName, link } = ownerOf(place)
      return { owner: { ownerKind, ownerName }, link }
    })
}

/** Every thing, item, routine and changed thing on a map, with the lists of its own. */
function* ownLists({ project, maps }: UsageOwnersInput): Iterable<{ place: UsagePlace; lists: ActionData[][] }> {
  const nowhere = { mapId: null, placementId: null }
  for (const def of project.entityLibrary ?? []) {
    yield { place: { ...nowhere, owner: { kind: 'thing', id: def.id } }, lists: listsOf(def) }
  }
  for (const { id, use } of project.items ?? []) {
    yield { place: { ...nowhere, owner: { kind: 'item', id } }, lists: use ? [use.actions] : [] }
  }
  for (const { id, actions } of project.routines ?? []) {
    yield { place: { ...nowhere, owner: { kind: 'routine', id } }, lists: [actions] }
  }
  for (const map of maps) yield* listsOnMap(map)
}

function* listsOnMap({ id: mapId, objectPlacements = [] }: MapData): ReturnType<typeof ownLists> {
  for (const placement of objectPlacements) {
    const { inline, overrides } = placement
    const lists = [...(inline ? listsOf(inline) : []), ...listsIn(overrides?.components ?? [])]
    yield { place: { mapId, placementId: placement.id, owner: placementOwner(placement) }, lists }
  }
}

function listsOf({ components, states = [] }: EntityDefinition): ActionData[][] {
  return [components, ...states.map((state) => state.components)].flatMap(listsIn)
}

function listsIn(components: readonly ComponentData[]): ActionData[][] {
  return components.flatMap(({ type, actions }) =>
    type === 'actions' && Array.isArray(actions) ? [actions as ActionData[]] : [],
  )
}
