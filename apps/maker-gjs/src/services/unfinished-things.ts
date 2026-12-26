import { type ActionData, blockBodies, type GameProjectData } from '@pixelrpg/engine'

import type { CheckupLink } from './game-checkup.model.ts'
import { ownLists } from './own-lists.ts'
import { type UsageOwnersInput, usageOwnerLookup } from './usage-owner.model.ts'

/** Who has something still to choose, and where to do it. */
export interface UnfinishedThing {
  readonly name: string
  readonly mapName?: string | null
  readonly link: CheckupLink | null
}

export interface UnfinishedInput extends UsageOwnersInput {
  readonly project: UsageOwnersInput['project'] & Pick<GameProjectData, 'maps'>
}

/**
 * Everybody with a step, a shop line or a pickup where something is still to
 * be chosen, or a teleport step to a map that is gone. They are saved as they
 * are, and a run skips that part, so the Checkup has to say it.
 */
export function unfinishedThings(input: UnfinishedInput): UnfinishedThing[] {
  // The project's own list and not the loaded maps: one that failed to load is not gone.
  const mapIds = new Set(input.project.maps.map(({ id }) => id))
  const goesNowhere = (action: ActionData): boolean =>
    (action.type === 'teleport' && !mapIds.has(action.targetMapId)) || blockBodies(action).flat().some(goesNowhere)
  const ownerOf = usageOwnerLookup(input)
  return [...ownLists(input)]
    .filter(
      ({ components, lists }) =>
        components.some((component) => LISTED.has(component.type) && hasOpenChoice(component)) ||
        lists.some((list) => hasOpenChoice(list) || list.some(goesNowhere)),
    )
    .map(({ place }) => {
      const { ownerName, mapName, link } = ownerOf(place)
      return { name: ownerName, mapName, link }
    })
}

/** A door is not here: each one on a map has a row of its own. */
const LISTED = new Set(['shop', 'item', 'actions'])

/** The keys that hold what a picker chose. */
const CHOICES = new Set(['itemId', 'routineId', 'targetMapId', 'sound', 'flag', 'entityId', 'taskId'])

function hasOpenChoice(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false
  return Object.entries(value).some(([key, inner]) => (inner === '' ? CHOICES.has(key) : hasOpenChoice(inner)))
}
