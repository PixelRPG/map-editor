import { type ActionData, type GameProjectData, type MapData, rawNamedBodies, type TextPath } from '@pixelrpg/engine'
import type { ActionPlace, PathStep } from '@pixelrpg/gjs'

import type { CheckupLink } from './checkup/row.ts'

/** Which row of the page a link opens it is about. */
export type LinkRow =
  /** The one that says a text: `path` in what the link leads to, `words` in every language. */
  | { readonly kind: 'text'; readonly path: TextPath; readonly words: readonly string[] }
  /** The first step that names the flag, item, routine or sound `id`. */
  | { readonly kind: 'names'; readonly id: string }
  | { readonly kind: 'step'; readonly place: ActionPlace }
  /** Where another picture is chosen for one that is gone: in the step at `place`, else on the page itself. */
  | { readonly kind: 'picture'; readonly place?: ActionPlace }
  /** When the state `state` of a thing is on. */
  | { readonly kind: 'state'; readonly state: string }
  /** When a thing is there at all. */
  | { readonly kind: 'presence' }
  /** The first of its words, where there are none yet. */
  | { readonly kind: 'words' }
  /** The row of `id` in a list of the Game page. */
  | { readonly kind: 'listed'; readonly id: string }
  /** That nothing sets the thing off, with the button that mends it. */
  | { readonly kind: 'start' }

/** The widget name of the row of `id` in a list of the Game page. */
export const listedRowName = (id: string): string => `listed-${id}`

/** Whether the step `index` of `list` is the one looked for. */
type IsStep = (action: ActionData, list: readonly ActionData[], index: number) => boolean

/** `link` to the row that is about `id`. */
export const linkNaming = (link: CheckupLink, id: string): CheckupLink => ({ ...link, row: { kind: 'names', id } })

/** The step of the action lists in `holder` that `row` is about; `null` when no step is. */
export function stepOf(holder: unknown, row: LinkRow): ActionPlace | null {
  switch (row.kind) {
    case 'text':
      return stepSaying(holder, row.path)
    case 'names':
      return firstStep(listsIn(holder), (action) => holds(ownValues(action), row.id))
    case 'step':
      return row.place
    case 'picture':
      return row.place ?? null
    case 'state':
    case 'presence':
    case 'start':
    case 'words':
    case 'listed':
      return null
  }
}

/** The first step in `lists` that `isIt`, with the way to it; what a step holds comes after the step. */
export function firstStep(lists: readonly (readonly ActionData[])[], isIt: IsStep): ActionPlace | null {
  for (const list of lists) {
    const found = stepIn(list, isIt, [])
    if (found) return found
  }
  return null
}

function stepIn(list: readonly ActionData[], isIt: IsStep, path: readonly PathStep[]): ActionPlace | null {
  for (const [index, action] of list.entries()) {
    if (isIt(action, list, index)) return { path, action: action.id }
    for (const { body, list: inner } of rawNamedBodies(action)) {
      const step = { action: action.id, body }
      const found = Array.isArray(inner) ? stepIn(inner, isIt, [...path, step]) : null
      if (found) return found
    }
  }
  return null
}

/** What a step says of itself, without the lists in it. */
export function ownValues(action: ActionData): unknown {
  const lists = new Set(rawNamedBodies(action).map(({ list }) => list))
  const without = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(without)
    if (typeof value !== 'object' || value === null) return value
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, inner]) => !lists.has(inner))
        .map(([key, inner]) => [key, without(inner)]),
    )
  }
  return without(action)
}

function holds(value: unknown, id: string): boolean {
  if (typeof value !== 'object' || value === null) return value === id
  return Object.values(value).some((inner) => holds(inner, id))
}

/** Every action list of a thing, a placement, an item or a routine that is in no step. */
export function listsIn(holder: unknown): ActionData[][] {
  if (typeof holder !== 'object' || holder === null) return []
  return Object.entries(holder).flatMap(([key, value]) =>
    key === 'actions' && Array.isArray(value) ? [value as ActionData[]] : listsIn(value),
  )
}

/** What a thing, a placement, an item or a routine says of itself, without its steps. */
export function withoutSteps(holder: unknown): unknown {
  if (Array.isArray(holder)) return holder.map(withoutSteps)
  if (typeof holder !== 'object' || holder === null) return holder
  const own = Object.entries(holder).filter(([key, value]) => key !== 'actions' || !Array.isArray(value))
  return Object.fromEntries(own.map(([key, value]) => [key, withoutSteps(value)]))
}

/** The step that says the text at `path`; an answer belongs to its question. */
function stepSaying(holder: unknown, path: TextPath): ActionPlace | null {
  let at = path.indexOf('actions')
  if (at < 0) return null
  let list = path.slice(0, at + 1).reduce<unknown>((held, key) => (held as Record<string, unknown>)?.[key], holder)
  const steps: PathStep[] = []
  for (;;) {
    const action = (Array.isArray(list) ? list[Number(path[at + 1])] : undefined) as ActionData | undefined
    if (!action?.id) return null
    const bodies = rawNamedBodies(action)
    const isAnswer = action.type === 'ask' && path[at + 2] === 'options' && path[at + 4] === 'actions'
    const inner = isAnswer ? bodies[Number(path[at + 3])] : bodies.find(({ body }) => body === path[at + 2])
    if (!inner) return { path: steps, action: action.id }
    steps.push({ action: action.id, body: inner.body })
    list = inner.list
    at += isAnswer ? 4 : 2
  }
}

/** What the page `link` opens is about, as the game holds it. */
export function holderOf(
  { action, target }: CheckupLink,
  data: Pick<GameProjectData, 'entityLibrary' | 'items' | 'routines'>,
  maps: readonly MapData[],
): unknown {
  const byId = <T extends { id: string }>(list: readonly T[] | undefined, id: unknown = target) =>
    list?.find((one) => one.id === id) ?? null
  switch (action) {
    case 'win.focus-placement':
      return Array.isArray(target) ? byId(byId(maps, target[0])?.objectPlacements, target[1]) : null
    case 'win.open-character':
    case 'win.open-object':
      return byId(data.entityLibrary)
    case 'win.edit-item':
      return byId(data.items)
    case 'win.edit-routine':
      return byId(data.routines)
    default:
      return null
  }
}
