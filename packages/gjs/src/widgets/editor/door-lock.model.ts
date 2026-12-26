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

const isDoor = ({ components }: LockableThing): boolean => components.some(({ type }) => type === 'teleport')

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
  if (!isDoor(thing)) return false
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

/** What keeps a door shut, as {@link lockedLike} made it. */
export interface DoorLock {
  readonly itemId: string
  /** What the door does for whoever has the item, without the step that takes it. */
  readonly inside: readonly ActionData[]
}

/** The one item `condition` asks for, or `null` when it asks for anything else too. */
function itemAskedFor(condition: IfAction['condition']): string | null {
  if (!isCondition(condition)) return null
  const [leaf, ...others] = conditionLeaves(condition)
  return others.length === 0 && leaf && 'type' in leaf && leaf.type === 'has-item' ? leaf.itemId : null
}

/**
 * The lock of a door while it is built as {@link lockedLike} builds one; other
 * words for "locked" and another list inside change nothing about that. `null`
 * for a list somebody made or rebuilt by hand: nobody can say what is the lock in it.
 */
export function lockOf(thing: LockableThing): DoorLock | null {
  const [question, ...beside] = listOf(thing)
  if (!isDoor(thing) || question?.type !== 'if' || beside.length > 0) return null
  const itemId = itemAskedFor(question.condition)
  const [take, ...inside] = question.then
  const [words, stop, ...more] = question.otherwise ?? []
  const isOwn =
    itemId !== null &&
    take?.type === 'take-item' &&
    take.itemId === itemId &&
    words?.type === 'show-text' &&
    stop?.type === 'stop' &&
    more.length === 0
  return isOwn ? { itemId, inside } : null
}

/** Whether a door asks for an item in a list that is no {@link lockOf}: it stays as somebody made it. */
export function isLockedByHand(thing: LockableThing): boolean {
  return isDoor(thing) && lockOf(thing) === null && withInner(listOf(thing)).some(asksForItem)
}

/** The list of a locked door that now wants the item `gate` asks for; the words stay. */
export function lockedWith(thing: LockableThing, gate: readonly ActionData[]): readonly ActionData[] | null {
  const [question] = listOf(thing)
  const [take, ...inside] = question?.type === 'if' ? question.then : []
  const wanted = gate.find((action): action is IfAction => action.type === 'if')
  const itemId = wanted && itemAskedFor(wanted.condition)
  if (!lockOf(thing) || question?.type !== 'if' || take?.type !== 'take-item' || !wanted || !itemId) return null
  // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
  return [{ ...question, condition: wanted.condition, then: [{ ...take, itemId }, ...inside] }]
}
