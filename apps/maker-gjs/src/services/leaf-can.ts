import {
  type ConditionLeaf,
  evaluateCondition,
  type FlagValue,
  isPersonCondition,
  type PersonCondition,
} from '@pixelrpg/engine'

import { answerId } from './answers-asked-for.ts'

/** What a project has at all, by id. */
export interface Known {
  readonly items: { has(id: string): boolean }
  readonly people: { has(id: string): boolean }
  readonly tasks: { has(id: string): boolean }
  /** Every `answerId`. */
  readonly answers: { has(id: string): boolean }
}

/** What flags can come to. */
export interface FlagsPossible {
  /** Every value a flag of the project can have. */
  readonly values: { get(id: string): ReadonlySet<FlagValue> | undefined }
  /** Number flags something counts up or down: they may get anywhere. */
  readonly counted: { has(id: string): boolean }
}

/** What flags, bags and people can come to. */
export interface Possible extends FlagsPossible {
  readonly items: ReadonlySet<string>
  /** Whom each condition about people can be true for; `null` = it may be anybody. */
  readonly people: Readonly<Record<PersonCondition['type'], ReadonlySet<string> | null>>
  readonly doneTasks: ReadonlySet<string>
  /** Every `answerId` somebody can give; `null` = it may be any. */
  readonly answers: ReadonlySet<string> | null
}

/**
 * Whether one leaf of a condition can ever be true. An id the project does not
 * have is the business of another row of the Checkup, so it counts as "it can".
 */
export function leafCan(leaf: ConditionLeaf, known: Known, possible: Possible): boolean {
  if ('itemId' in leaf) return !known.items.has(leaf.itemId) || possible.items.has(leaf.itemId)
  if ('taskId' in leaf) {
    return leaf.equals === false || !known.tasks.has(leaf.taskId) || possible.doneTasks.has(leaf.taskId)
  }
  if ('askId' in leaf) {
    // `null` is how it begins: nobody has asked.
    const id = answerId(leaf)
    return leaf.optionId === null || !known.answers.has(id) || (possible.answers?.has(id) ?? true)
  }
  if (isPersonCondition(leaf)) {
    if (leaf.equals === false || !known.people.has(leaf.entityId)) return true
    return possible.people[leaf.type]?.has(leaf.entityId) ?? true
  }
  // More than can play is a row of its own, and fewer play whenever somebody stops.
  if ('atLeast' in leaf) return true
  // A game without any coins is a row of its own, too.
  if ('amount' in leaf) return true
  return flagCan(leaf, possible)
}

/** The same for a question about a flag. */
export function flagCan(leaf: Extract<ConditionLeaf, { flag: string }>, { values, counted }: FlagsPossible): boolean {
  const reached = values.get(leaf.flag)
  if (!reached || counted.has(leaf.flag)) return true
  return [...reached].some((value) => evaluateCondition(leaf, { flags: { [leaf.flag]: value }, bag: {}, gold: 0 }))
}
