import { type ActionData, blockBodies, type GameProjectData } from '@pixelrpg/engine'

import { ownLists } from './own-lists.ts'
import { type UsageOwnerRow, type UsageOwnersInput, usageOwnerLookup } from './usage-owner.model.ts'

/** The things on maps that the steps of a list are about: who walks or comes along, and what the camera looks at. */
function thingsIn(list: readonly ActionData[]): string[] {
  return list.flatMap((action) => [
    ...('targetPlacementId' in action && action.target === 'placement' && action.targetPlacementId
      ? [action.targetPlacementId]
      : []),
    ...blockBodies(action).flatMap(thingsIn),
  ])
}

function whoNeeds(input: UsageOwnersInput, isMeant: (placementId: string) => boolean): UsageOwnerRow[] {
  return [...ownLists(input)]
    .filter(({ lists }) => lists.some((list) => thingsIn(list).some(isMeant)))
    .map(({ place }) => place)
    .map(usageOwnerLookup(input))
}

/** Everything with a step about the thing `entityId` where it stands on a map. What it has itself goes with it. */
export function neededBy(input: UsageOwnersInput, entityId: string): UsageOwnerRow[] {
  const isIt = ({ defId }: { defId?: string }) => defId === entityId
  const placed = new Set(input.maps.flatMap((map) => (map.objectPlacements ?? []).filter(isIt).map(({ id }) => id)))
  if (placed.size === 0) return []
  const rest = {
    ...input,
    project: {
      ...input.project,
      entityLibrary: (input.project.entityLibrary ?? []).filter(({ id }) => id !== entityId),
    },
    maps: input.maps.map((map) => ({ ...map, objectPlacements: map.objectPlacements?.filter((it) => !isIt(it)) })),
  }
  return whoNeeds(rest, (id) => placed.has(id))
}

/** Everything with a step about a thing that stands on no map any more. */
export function needGoneThings(
  input: UsageOwnersInput & { readonly project: Pick<GameProjectData, 'maps'> },
): UsageOwnerRow[] {
  const loaded = new Set(input.maps.map(({ id }) => id))
  // A map that did not load still has its things.
  if (input.project.maps.some(({ id }) => !loaded.has(id))) return []
  const there = new Set(input.maps.flatMap(({ objectPlacements = [] }) => objectPlacements.map(({ id }) => id)))
  return whoNeeds(input, (id) => !there.has(id))
}
