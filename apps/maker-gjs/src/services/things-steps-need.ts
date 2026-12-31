import { type ActionData, blockBodies, type GameProjectData } from '@pixelrpg/engine'

import { ownLists } from './own-lists.ts'
import { type UsageOwnerRow, type UsageOwnersInput, usageOwnerLookup } from './usage-owner.model.ts'

/** The thing on a map that a step is about: who walks or comes along, and what the camera looks at. */
const thingOf = (action: ActionData): string | null =>
  ('targetPlacementId' in action && action.target === 'placement' && action.targetPlacementId) || null

/** The ids of all things on maps that a step anywhere in the game is about. */
export function thingsInSteps(input: UsageOwnersInput): ReadonlySet<string> {
  const found = new Set<string>()
  const read = (action: ActionData): void => {
    const thing = thingOf(action)
    if (thing) found.add(thing)
    for (const body of blockBodies(action)) body.forEach(read)
  }
  for (const { lists } of ownLists(input)) for (const list of lists) list.forEach(read)
  return found
}

function whoHas(input: UsageOwnersInput, isMeant: (action: ActionData) => boolean): UsageOwnerRow[] {
  const isIn = (list: readonly ActionData[]): boolean =>
    list.some((action) => isMeant(action) || blockBodies(action).some(isIn))
  return [...ownLists(input)]
    .filter(({ lists }) => lists.some(isIn))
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
  return whoHas(rest, (action) => placed.has(thingOf(action) ?? ''))
}

/** Everything with a step about a thing that stands on no map any more, or that runs a scene that is gone. */
export function needGoneThings(
  input: UsageOwnersInput & { readonly project: Pick<GameProjectData, 'maps'> },
): UsageOwnerRow[] {
  const loaded = new Set(input.maps.map(({ id }) => id))
  // A map that did not load still has its things.
  if (input.project.maps.some(({ id }) => !loaded.has(id))) return []
  const there = new Set(input.maps.flatMap(({ objectPlacements = [] }) => objectPlacements.map(({ id }) => id)))
  const scenes = new Set((input.project.routines ?? []).map(({ id }) => id))
  return whoHas(input, (action) => {
    if (action.type === 'call-routine') return !!action.routineId && !scenes.has(action.routineId)
    const thing = thingOf(action)
    return thing !== null && !there.has(thing)
  })
}
