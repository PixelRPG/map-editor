import {
  type ActionData,
  blockBodies,
  type ComponentData,
  conditionLeaves,
  type EntityState,
  isCondition,
  sameJsonValue,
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

export const isDoor = ({ components }: LockableThing): boolean => components.some(({ type }) => type === 'teleport')

const flagsSetBy = (actions: readonly ActionData[]): string[] =>
  actions.flatMap((action) => (action.type === 'set-flag' ? [action.flag] : []))

const asksForItem = (action: ActionData): boolean =>
  action.type === 'if' &&
  isCondition(action.condition) &&
  conditionLeaves(action.condition).some((leaf) => 'type' in leaf && leaf.type === 'has-item')

/** Whether "Needs a key or a ticket" can be offered: a door that opens for everybody so far. */
export function canBeLocked(thing: LockableThing): boolean {
  return isDoor(thing) && !withInner(listOf(thing)).some(asksForItem)
}

/**
 * Whether a door asks nobody again once it was opened, because it has a state
 * without a list. Any other, like a hidden way, has to remember it in its
 * lock, or it would ask at every visit for the key it took away.
 */
export function staysOpen(thing: LockableThing): boolean {
  const set = new Set(flagsSetBy(listOf(thing)))
  return (thing.states ?? []).some(({ when, components = [] }) => {
    const isEmptied = components.some(({ type, actions: own }) => type === 'actions' && (own as unknown[]).length === 0)
    return isEmptied && isCondition(when) && conditionLeaves(when).some((leaf) => 'flag' in leaf && set.has(leaf.flag))
  })
}

/**
 * The list of a door that now asks like `gate`, the list of a gate: what it did
 * until now happens to whoever has the item. The others hear the words of the
 * gate, and a `stop` keeps them on this side. With `remembers` the item is
 * taken once, and from then on the flag of the gate opens the door as well.
 */
export function lockedLike(
  actions: readonly ActionData[],
  gate: readonly ActionData[],
  remembers = false,
): IfAction | null {
  const question = gate.find((action): action is IfAction => action.type === 'if')
  if (!question) return null
  const taken = collectActionIds(actions)
  const renamed = (action: ActionData): ActionData => {
    const id = makeActionId(action.type, taken)
    taken.add(id)
    return { ...action, id }
  }
  const itemId = itemAskedFor(question.condition)
  const [flag] = flagsSetBy(question.then)
  if (remembers && (!itemId || !flag)) return null
  const opening = question.then.filter(({ type }) => type === 'take-item' || (remembers && type === 'set-flag'))
  return {
    ...(renamed(question) as IfAction),
    ...(remembers && itemId ? { condition: itemOrOpen(itemId, flag) } : {}),
    // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
    then: [
      ...opening
        .map(renamed)
        .map((action) => (remembers && action.type === 'take-item' ? { ...action, once: true } : action)),
      ...actions,
    ],
    otherwise: [...(question.otherwise ?? []).map(renamed), renamed({ id: '', type: 'stop' })],
  }
}

/** What keeps a door shut, as {@link lockedLike} made it. */
export interface DoorLock {
  readonly itemId: string
  /** What the door does for whoever has the item, without the step that takes it. */
  readonly inside: readonly ActionData[]
  /** The flag with which it remembers that it was opened; `null` for a door that {@link staysOpen}. */
  readonly flag: string | null
}

const itemOrOpen = (itemId: string, flag: string): IfAction['condition'] => ({
  type: 'any',
  of: [
    { type: 'has-item', itemId },
    { type: 'flag-is', flag, equals: true },
  ],
})

/** The item and the flag of an {@link itemOrOpen}, or `null` for any other question. */
function askedOnce(condition: IfAction['condition']): { itemId: string; flag: string } | null {
  if (!isCondition(condition)) return null
  const [item, open] = conditionLeaves(condition)
  if (!item || !('type' in item) || item.type !== 'has-item' || !open || !('flag' in open)) return null
  return sameJsonValue(condition, itemOrOpen(item.itemId, open.flag)) ? { itemId: item.itemId, flag: open.flag } : null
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
  const once = askedOnce(question.condition)
  const itemId = once?.itemId ?? itemAskedFor(question.condition)
  const [take, ...others] = question.then
  const [mark, ...rest] = others
  const isMarked = once !== null && mark?.type === 'set-flag' && mark.flag === once.flag && mark.value === true
  const [words, stop, ...more] = question.otherwise ?? []
  const isOwn =
    itemId !== null &&
    take?.type === 'take-item' &&
    take.itemId === itemId &&
    (once === null || (isMarked && take.once === true)) &&
    words?.type === 'show-text' &&
    stop?.type === 'stop' &&
    more.length === 0
  return isOwn ? { itemId, inside: once ? rest : others, flag: once?.flag ?? null } : null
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
  const lock = lockOf(thing)
  if (!lock || question?.type !== 'if' || take?.type !== 'take-item' || !wanted || !itemId) return null
  const condition = lock.flag ? itemOrOpen(itemId, lock.flag) : wanted.condition
  // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
  return [{ ...question, condition, then: [{ ...take, itemId }, ...inside] }]
}
