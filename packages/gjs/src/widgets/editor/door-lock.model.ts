import {
  type ActionData,
  blockBodies,
  type ComponentData,
  conditionLeaves,
  type EntityState,
  isCondition,
} from '@pixelrpg/engine'

import { collectActionIds, type IfAction, makeActionId } from './event-action-model.ts'

/** A thing as the editor holds it: what it is made of, and what its states make of it. */
export interface LockableThing {
  readonly components: readonly ComponentData[]
  readonly states?: readonly EntityState[]
}

const listOf = ({ components }: Pick<LockableThing, 'components'>): readonly ActionData[] =>
  (components.find(({ type }) => type === 'actions')?.actions as ActionData[] | undefined) ?? []

/** `actions` and everything inside their blocks. */
const withInner = (actions: readonly ActionData[]): ActionData[] =>
  actions.flatMap((action) => [action, ...withInner(blockBodies(action).flat())])

const asksForItem = (action: ActionData): boolean =>
  action.type === 'if' &&
  isCondition(action.condition) &&
  conditionLeaves(action.condition).some((leaf) => 'type' in leaf && leaf.type === 'has-item')

/**
 * Whether "Needs a key or a ticket" can be offered: a door that opens for
 * everybody so far, and that stays open once it was opened. One without such a
 * state would ask for the key again at every visit, after it was taken away.
 */
export function canBeLocked(thing: LockableThing): boolean {
  if (!thing.components.some(({ type }) => type === 'teleport')) return false
  const actions = listOf(thing)
  if (withInner(actions).some(asksForItem)) return false
  const set = new Set(actions.flatMap((action) => (action.type === 'set-flag' ? [action.flag] : [])))
  return (thing.states ?? []).some(({ when, components = [] }) => {
    const isEmptied = components.some(({ type, actions: own }) => type === 'actions' && (own as unknown[]).length === 0)
    return isEmptied && isCondition(when) && conditionLeaves(when).some((leaf) => 'flag' in leaf && set.has(leaf.flag))
  })
}

/**
 * The list of a door that now asks like `gate`, the list of a gate: what it did
 * until now happens to whoever has the item. The others hear the words of the
 * gate, and a `stop` keeps them on this side.
 */
export function lockedLike(actions: readonly ActionData[], gate: readonly ActionData[]): IfAction | null {
  const question = gate.find((action): action is IfAction => action.type === 'if')
  if (!question) return null
  const taken = collectActionIds(actions)
  const renamed = (action: ActionData): ActionData => {
    const id = makeActionId(action.type, taken)
    taken.add(id)
    return { ...action, id }
  }
  return {
    ...(renamed(question) as IfAction),
    // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
    then: [...question.then.filter(({ type }) => type === 'take-item').map(renamed), ...actions],
    otherwise: [...(question.otherwise ?? []).map(renamed), renamed({ id: '', type: 'stop' })],
  }
}
