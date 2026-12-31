import {
  ACTION_TYPES,
  type ActionData,
  type ComponentData,
  type Condition,
  effectiveLanguages,
  type EntityDefinition,
  type EntityState,
  type GameProjectData,
  evaluateCondition,
  opensTheWay,
  placementOwner,
  rawNamedBodies,
  resolvePlacementDefinition,
  resolveText,
} from '@pixelrpg/engine'
import type { PathStep } from '@pixelrpg/gjs'

import { conditionCan } from './condition-can.ts'
import type { LinkRow } from './link-row.ts'
import { type InGameInput, itemsOf, knowsEveryMap } from './lists-in-game.ts'
import { type UsageOwnerRow, type UsagePlace, usageOwnerLookup } from './usage-owner.model.ts'

/** An item that more gates use up than there are of it. */
export interface TooFewKeys {
  readonly itemName: string
  /** How many there are in the whole game. */
  readonly count: number
  /** Every gate that uses one up, with the way to where it asks. */
  readonly gates: readonly UsageOwnerRow[]
}

type SetFlag = Extract<ActionData, { type: 'set-flag' }>
type IfAction = Extract<ActionData, { type: 'if' }>

/** One step with the list it stands in and everything around it. */
interface Step {
  readonly action: ActionData
  readonly list: readonly ActionData[]
  readonly around: readonly PathStep[]
  /** The question whose "then" is its own list. */
  readonly asked: IfAction | null
  /** Whether it stands behind something that happens only once. */
  readonly isOnce: boolean
}

interface Placed {
  readonly place: UsagePlace
  readonly thing: EntityDefinition
  readonly steps: readonly Step[]
}

/**
 * Gates that each use up the same key, and fewer keys than gates: one of them
 * stays shut for ever. Named only where it is certain. Whoever gives a key more
 * than once, sells or drops it, and a gate that opens in another way as well,
 * end the count.
 */
export function tooFewKeys(input: InGameInput & { readonly project: Pick<GameProjectData, 'flags'> }): TooFewKeys[] {
  if (!knowsEveryMap(input)) return []
  const { project, maps } = input
  const own = new Set((project.flags ?? []).flatMap(({ id, scope }) => (scope === 'thing' ? [id] : [])))
  const placed = maps.flatMap(({ id: mapId, objectPlacements = [] }) =>
    objectPlacements.flatMap((placement): Placed[] => {
      const thing = resolvePlacementDefinition(placement, project.entityLibrary ?? [])
      const place = { mapId, placementId: placement.id, owner: placementOwner(placement) }
      return thing ? [{ place, thing, steps: partsOf(thing).flatMap(stepsOf) }] : []
    }),
  )
  const hero = (project.entityLibrary ?? []).find(({ id }) => id === project.playerActorId)
  // Each of these can run again and again.
  const anywhere = [
    ...(project.items ?? []).flatMap(({ use }) => walkList(use?.actions)),
    ...(project.routines ?? []).flatMap(({ actions }) => walkList(actions)),
    ...(hero ? partsOf(hero).flatMap(stepsOf) : []),
  ]
  const everything = [...anywhere, ...placed.flatMap(({ steps }) => steps)].map(({ action }) => action)
  // A step of a newer app may do anything.
  if (everything.some(({ type }) => !(ACTION_TYPES as readonly string[]).includes(type))) return []

  const gates = Map.groupBy(
    placed.flatMap((one) => {
      const isMoved = everything.some(
        (action) => 'targetPlacementId' in action && action.targetPlacementId === one.place.placementId,
      )
      const wants = isMoved ? null : usesUp(one, own)
      return wants ? [{ ...wants, place: one.place }] : []
    }),
    ({ itemId }) => itemId,
  )
  const { default: locale } = effectiveLanguages(project.languages)
  const ownerOf = usageOwnerLookup(input)
  return [...gates].flatMap(([itemId, askers]) => {
    const isAnywhere = anywhere.some(({ action }) => action.type === 'give-item' && action.itemId === itemId)
    const count = isAnywhere ? Infinity : placed.reduce((sum, one) => sum + givenBy(one, itemId, own), 0)
    const wanted = askers.reduce((sum, { qty }) => sum + qty, 0)
    // With one gate, or no key at all, there are other words for it.
    if (askers.length < 2 || count === 0 || count >= wanted) return []
    const item = project.items?.find(({ id }) => id === itemId)
    if (!item) return []
    const found = askers.map(({ place, row }) => {
      const owner = ownerOf(place)
      return { ...owner, link: owner.link && { ...owner.link, row } }
    })
    return [{ itemName: resolveText(item.name, locale, locale), count, gates: found }]
  })
}

const partsOf = ({ components, states = [] }: EntityDefinition): ComponentData[] => [
  ...components,
  ...states.flatMap((state) => state.components),
]

const stepsOf = ({ type, actions }: ComponentData): Step[] =>
  type === 'actions' && Array.isArray(actions) ? walkList(actions as ActionData[]) : []

function walkList(
  list: readonly ActionData[] = [],
  { around = [], asked = null, isOnce = false }: Partial<Pick<Step, 'around' | 'asked' | 'isOnce'>> = {},
): Step[] {
  return list.flatMap((action) => [
    { action, list, around, asked, isOnce: isOnce || action.once === true },
    ...rawNamedBodies(action).flatMap(({ body, list: inner }) =>
      Array.isArray(inner)
        ? walkList(inner as ActionData[], {
            around: [...around, { action: action.id, body }],
            asked: action.type === 'if' && body === 'then' ? action : null,
            // What is repeated happens more than once, whatever is around it.
            isOnce: action.type !== 'repeat' && (isOnce || action.once === true),
          })
        : [],
    ),
  ])
}

const isOnWith = (when: Condition | undefined, { flag, value }: SetFlag): boolean =>
  !!when && evaluateCondition(when, { flags: { [flag]: value }, bag: {}, gold: 0 })

/** The one thing a state waits for, when that is something the thing remembers for itself. */
const ownFlagOf = ({ when }: EntityState, own: ReadonlySet<string>): string | null =>
  when && 'flag' in when && own.has(when.flag) ? when.flag : null

/** Which item a gate takes away for good as it opens; `null` when it need not, or when that is not certain. */
function usesUp(
  { thing, steps }: Placed,
  own: ReadonlySet<string>,
): { itemId: string; qty: number; row: LinkRow } | null {
  const { components, states = [] } = thing
  if (!opensTheWay(components, states)) return null
  if (steps.some(({ action }) => MOVES_IT.has(action.type))) return null
  const opening = states.filter((state) =>
    state.components.some(({ type, blocking }) => type === 'collision' && blocking === false),
  )
  const flags = new Set(opening.map((state) => ownFlagOf(state, own)))
  const [flag] = flags
  if (flags.size !== 1 || flag === null) return null

  const opens = steps.filter(({ action }) => action.type === 'set-flag' && action.flag === flag)
  const [first] = opens
  if (!first || steps.some(({ action }) => action.type === 'change-counter' && action.flag === flag)) return null
  const taken = first.list.find((action) => action.type === 'take-item')
  if (taken?.type !== 'take-item' || !first.asked) return null
  const { itemId, qty = 1 } = taken
  const needsIt = opens.every(
    ({ list, asked }) =>
      asked &&
      list.some((action) => action.type === 'take-item' && action.itemId === itemId) &&
      // Without the item it can only be true once the gate is open.
      !conditionCan(
        asked.condition,
        (leaf) => !('itemId' in leaf && leaf.itemId === itemId) && !('flag' in leaf && leaf.flag === flag),
      ),
  )
  const place = { path: first.around.slice(0, -1), action: first.asked.id }
  return needsIt ? { itemId, qty, row: { kind: 'step', place } } : null
}

/** These can open the way without a key, or do what is not to be seen here. */
const MOVES_IT: ReadonlySet<ActionData['type']> = new Set(['go-away', 'move-route', 'friend-join', 'call-routine'])

/** How many of an item somebody on a map gives in a whole game. */
function givenBy({ thing, steps }: Placed, itemId: string, own: ReadonlySet<string>): number {
  let count = 0
  for (const component of partsOf(thing)) {
    if (!itemsOf(component).includes(itemId)) continue
    // Picked up it is gone, and so is what was in a pot; sold or dropped there is always another one.
    const isGone = component.type === 'item' || component.type === 'carriable'
    if (!isGone || thing.components.some(({ type }) => type === 'hostile')) return Infinity
    count += Number(component.qty ?? 1)
  }
  for (const step of steps) {
    const { action } = step
    if (action.type !== 'give-item' || action.itemId !== itemId) continue
    if (!step.isOnce && !isEmptyAfter(thing, step, steps, own)) return Infinity
    count += action.qty ?? 1
  }
  return count
}

/** Whether giving it changes what the thing does from then on, as a chest does that is open. */
function isEmptyAfter(
  { components, states = [] }: EntityDefinition,
  { list }: Step,
  steps: readonly Step[],
  own: ReadonlySet<string>,
): boolean {
  if (!components.some(({ actions }) => actions === list)) return false
  return list.some((action) => {
    if (action.type !== 'set-flag' || !own.has(action.flag)) return false
    const isSetOnce = steps.every(
      ({ action: other }) => other === action || !('flag' in other) || other.flag !== action.flag,
    )
    const isReplaced = states.some(
      ({ when, components: then }) => isOnWith(when, action) && then.some(({ type }) => type === 'actions'),
    )
    return isSetOnce && isReplaced
  })
}
