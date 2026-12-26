import { basePlacementDefinition } from '../entity/data-access.ts'
import { type ActionData, rawNamedBodies } from '../types/data/ActionData.ts'
import type { AskedBy } from '../types/data/Condition.ts'
import type { ComponentData, EntityDefinition } from '../types/data/EntityDefinition.ts'
import type { GameProjectData } from '../types/data/GameProjectData.ts'
import type { MapData } from '../types/data/MapData.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import type { ObjectPlacement } from '../types/data/ObjectPlacement.ts'
import type { RoutineDefinition } from '../types/data/routines.ts'
import { sameJsonValue } from '../utils/json-edit.ts'

type AskAction = Extract<ActionData, { type: 'ask' }>

/** A question of the project whose last answer the game remembers. */
export interface Question {
  readonly askedBy: AskedBy
  readonly ask: AskAction
  /** The answers that lead to it, the first one first; none for a question that comes by itself. */
  readonly after: readonly LocalizedText[]
}

/** One list of steps somebody has, and the name its questions go by. */
interface AskingList {
  readonly askedBy: AskedBy
  readonly actions: unknown
}

type FoundAsk = Pick<Question, 'ask' | 'after'>

/** Every `ask` of a list, also those inside blocks. */
function asksIn(actions: unknown, after: readonly LocalizedText[] = []): FoundAsk[] {
  if (!Array.isArray(actions)) return []
  return (actions as (ActionData | null)[]).flatMap((action) => {
    if (action === null || typeof action !== 'object') return []
    const options = action.type === 'ask' && Array.isArray(action.options) ? action.options : null
    const inside = rawNamedBodies(action).flatMap(({ list }, i) =>
      asksIn(list, options ? [...after, options[i]?.label ?? ''] : after),
    )
    return options ? [{ ask: action as AskAction, after }, ...inside] : inside
  })
}

function listsOf(components: readonly ComponentData[] | undefined, askedBy: AskedBy): AskingList[] {
  return (components ?? []).flatMap((component) =>
    component?.type === 'actions' ? [{ askedBy, actions: component.actions }] : [],
  )
}

/** What a definition asks: always, then in each of its states. */
function listsOfDefinition(
  { components, states }: EntityDefinition,
  askedBy: Exclude<AskedBy, { kind: 'routine' }>,
): AskingList[] {
  return [
    ...listsOf(components, askedBy),
    ...(states ?? []).flatMap(({ id: state, components }) => listsOf(components, { ...askedBy, state })),
  ]
}

/** Everything a placed thing may ask: what its library entry asks counts for all of them. */
function listsOfPlacement(
  placement: ObjectPlacement,
  mapId: string,
  library: readonly EntityDefinition[],
): AskingList[] {
  const here: AskedBy = { kind: 'placement', mapId, id: placement.id }
  const base = basePlacementDefinition(placement, library)
  return [
    ...(base ? listsOfDefinition(base, placement.inline ? here : { kind: 'thing', id: base.id }) : []),
    ...listsOf(placement.overrides?.components, here),
  ]
}

/** Whether a player reads the same question with the same answers, whatever follows them. */
function isSameQuestion(a: AskAction, b: AskAction): boolean {
  const words = ({ id, prompt, options }: AskAction) => ({
    id,
    prompt,
    options: options.map((option) => ({ id: option.id, label: option.label })),
  })
  return sameJsonValue(words(a), words(b))
}

/**
 * The questions of `lists`, each once. A list that was only copied, for one
 * placed thing or for a state, still asks what the first one asks; one that was
 * changed there asks something of its own.
 */
function questionsOf(lists: readonly AskingList[]): Question[] {
  const found: Question[] = []
  for (const { askedBy, actions } of lists) {
    for (const { ask, after } of asksIn(actions)) {
      if (!found.some((known) => isSameQuestion(known.ask, ask))) found.push({ askedBy, ask, after })
    }
  }
  return found
}

/** Every question of the project: of the library, of the scenes, and of what only one place on a map has. */
export function projectQuestions(
  { entityLibrary = [], routines = [] }: Pick<GameProjectData, 'entityLibrary' | 'routines'>,
  maps: readonly Pick<MapData, 'id' | 'objectPlacements'>[],
): Question[] {
  const things = entityLibrary.flatMap((entry) =>
    questionsOf(listsOfDefinition(entry, { kind: 'thing', id: entry.id })),
  )
  const scenes = routines.flatMap(({ id, actions }) => questionsOf([{ askedBy: { kind: 'routine', id }, actions }]))
  const places = maps.flatMap(({ id: mapId, objectPlacements = [] }) =>
    objectPlacements.flatMap((placement) =>
      questionsOf(listsOfPlacement(placement, mapId, entityLibrary)).filter(
        ({ askedBy }) => askedBy.kind === 'placement',
      ),
    ),
  )
  return [...things, ...scenes, ...places]
}

/** Where a question is asked in a running game. */
export interface AskingRun {
  /** The scene the step is in, if it is in one. */
  readonly routine?: RoutineDefinition
  readonly placement?: ObjectPlacement
  /** The map that placement is of. */
  readonly mapId?: string
  readonly library: readonly EntityDefinition[]
}

/**
 * Who asks `ask`, or `null` for a question nobody wrote: a shop's, the bag's.
 * Its answer is remembered nowhere.
 */
export function askerOf(ask: AskAction, { routine, placement, mapId, library }: AskingRun): AskedBy | null {
  const lists: AskingList[] = routine
    ? [{ askedBy: { kind: 'routine', id: routine.id }, actions: routine.actions }]
    : placement && mapId !== undefined
      ? listsOfPlacement(placement, mapId, library)
      : []
  return questionsOf(lists).find((known) => isSameQuestion(known.ask, ask))?.askedBy ?? null
}

/**
 * A copy of `value` in which whatever asked about an answer given to `from`
 * asks about `to`: a copied thing asks itself, not the one it was copied from.
 * The state is kept. `null` from `to` leaves the asker as it is.
 */
export function withAskers<T>(value: T, to: (askedBy: AskedBy) => AskedBy | null): T {
  return JSON.parse(JSON.stringify(value), (key, held: unknown) =>
    key === 'askedBy' && held !== null && typeof held === 'object' ? (to(held as AskedBy) ?? held) : held,
  ) as T
}
