import {
  type ActionData,
  blockBodies,
  type Condition,
  type ConditionLeaf,
  effectiveGameSystems,
  effectiveLanguages,
  evaluateCondition,
  type FlagValue,
  type GameProjectData,
  resolveText,
} from '@pixelrpg/engine'

import { ownLists } from './own-lists.ts'
import type { UsageOwnersInput } from './usage-owner.model.ts'

/** A task the player can never finish. */
export interface TaskNeverDone {
  readonly taskId: string
  /** The task's title in the project's own language. */
  readonly title: string
}

export interface TasksNeverDoneInput extends UsageOwnersInput {
  readonly project: UsageOwnersInput['project'] & Pick<GameProjectData, 'flags' | 'gameSystems'>
}

/** What the whole game can do to flags and bags, wherever it happens. */
interface Reach {
  readonly values: Map<string, Set<FlagValue>>
  /** Number flags something counts up or down: they may get anywhere. */
  readonly counted: Set<string>
  readonly items: Set<string>
}

/**
 * Tasks whose "done when" nothing in the game can make true: no step sets the
 * flag, nobody gives, sells or drops the item. Only what is certain is named;
 * whether the hero ever gets to such a step is not asked. A task that asks for
 * a flag or an item that is gone has a row of its own (`lostTaskRefs`).
 */
export function tasksNeverDone(input: TasksNeverDoneInput): TaskNeverDone[] {
  const { project } = input
  if (!project.tasks?.length || !effectiveGameSystems(project).some(({ id }) => id === 'tasks')) return []
  const reach = reachOf(input)
  const items = new Set((project.items ?? []).map(({ id }) => id))
  // An id the project does not have is the other row's business, so it counts as reached.
  const leafCan = (leaf: ConditionLeaf): boolean => {
    if ('itemId' in leaf) return !items.has(leaf.itemId) || reach.items.has(leaf.itemId)
    const values = reach.values.get(leaf.flag)
    if (!values || reach.counted.has(leaf.flag)) return true
    return [...values].some((value) => evaluateCondition(leaf, { flags: { [leaf.flag]: value }, bag: {}, gold: 0 }))
  }
  const { default: locale } = effectiveLanguages(project.languages)
  return project.tasks
    .filter(({ doneWhen }) => !conditionCan(doneWhen, leafCan))
    .map(({ id, title }) => ({ taskId: id, title: resolveText(title, locale, locale) }))
}

function conditionCan(condition: Condition, leafCan: (leaf: ConditionLeaf) => boolean): boolean {
  if (!('type' in condition)) return leafCan(condition)
  if (condition.type === 'all') return condition.of.every(leafCan)
  if (condition.type === 'any') return condition.of.some(leafCan)
  // "Not" holds as long as nothing happens.
  return condition.type === 'not' || leafCan(condition)
}

function reachOf(input: TasksNeverDoneInput): Reach {
  const reach: Reach = {
    values: new Map((input.project.flags ?? []).map(({ id, initial }) => [id, new Set([initial])])),
    counted: new Set(),
    items: new Set(),
  }
  const gives = (id: unknown): void => {
    if (typeof id === 'string') reach.items.add(id)
  }
  const visit = (action: ActionData): void => {
    if (action.type === 'set-flag') reach.values.get(action.flag)?.add(action.value)
    else if (action.type === 'change-counter') reach.counted.add(action.flag)
    else if (action.type === 'give-item') gives(action.itemId)
    for (const body of blockBodies(action)) body.forEach(visit)
  }
  for (const { components, lists } of ownLists(input)) {
    for (const list of lists) list.forEach(visit)
    for (const { type, itemId, dropItemId, stock } of components) {
      if (type === 'item') gives(itemId)
      else if (type === 'hostile') gives(dropItemId)
      else if (type === 'shop' && Array.isArray(stock)) for (const line of stock) gives(line?.itemId)
    }
  }
  return reach
}
