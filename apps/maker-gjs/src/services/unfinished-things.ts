import type { ActionData, ComponentData, GameProjectData, MapData } from '@pixelrpg/engine'

import type { CheckupLink } from './game-checkup.model.ts'
import { firstStep, ownValues } from './link-row.ts'
import { componentsOf, type OwnLists, ownLists, withLists } from './own-lists.ts'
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
  const goesNowhere = (action: ActionData): boolean => action.type === 'teleport' && !mapIds.has(action.targetMapId)
  const ownerOf = usageOwnerLookup(input)
  return [...ownLists(input)].flatMap((own) => {
    const { place } = own
    const { components, lists } = inUse(own, input)
    const step = firstStep(
      lists,
      (action) => hasOpenChoice(ownValues(action)) || goesNowhere(action) || lacksPicture(action),
    )
    if (!step && !components.some((one) => lacksOwnPicture(one) || (LISTED.has(one.type) && hasOpenChoice(one))))
      return []
    const { ownerName, mapName, link } = ownerOf(place)
    return [
      {
        name: ownerName,
        mapName,
        link: link && step ? { ...link, row: { kind: 'step' as const, place: step } } : link,
      },
    ]
  })
}

/** A step that shows a picture somebody still has to pick, and does nothing until then. */
const lacksPicture = (action: ActionData): boolean =>
  (action.type === 'leave-trace' || (action.type === 'show-sign' && action.sign === 'own')) &&
  isOpen(action.spriteSetId, action.spriteId)

/** The same for what stays behind a thing somebody takes away. */
const lacksOwnPicture = (component: ComponentData): boolean =>
  component.type === 'carriable' && component.leaves === 'picture' && isOpen(component.spriteSetId, component.spriteId)

const isOpen = (spriteSetId: unknown, spriteId: unknown): boolean => !spriteSetId || spriteId === undefined

/**
 * What of a library entry somebody can meet. An empty chest that is filled at
 * every place it stands is a pattern to place from, and nothing is missing in it.
 */
function inUse(own: OwnLists, { project, maps }: UnfinishedInput): Pick<OwnLists, 'components' | 'lists'> {
  const { owner, placementId } = own.place
  const def =
    owner.kind === 'thing' && !placementId ? project.entityLibrary?.find(({ id }) => id === owner.id) : undefined
  if (!def) return own
  const replaced = replacedEverywhere(def.id, maps)
  return withLists(componentsOf({ ...def, components: def.components.filter(({ type }) => !replaced.has(type)) }))
}

/** The kinds of component that every place of a library entry has of its own; none while it stands nowhere. */
function replacedEverywhere(defId: string, maps: readonly MapData[]): ReadonlySet<string> {
  const places = maps.flatMap(({ objectPlacements = [] }) => objectPlacements.filter((place) => place.defId === defId))
  const [first = [], ...others] = places.map(({ overrides }) => (overrides?.components ?? []).map(({ type }) => type))
  return new Set(first.filter((type) => others.every((types) => types.includes(type))))
}

/** A door is not here: each one on a map has a row of its own. */
const LISTED = new Set(['shop', 'item'])

/** The keys that hold what a picker chose. */
const CHOICES = new Set([
  'itemId',
  'routineId',
  'targetMapId',
  'sound',
  'flag',
  'entityId',
  'taskId',
  'askId',
  'optionId',
])

function hasOpenChoice(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false
  return Object.entries(value).some(([key, inner]) => (inner === '' ? CHOICES.has(key) : hasOpenChoice(inner)))
}
