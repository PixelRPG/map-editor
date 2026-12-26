import {
  type AnswerUsage,
  findAnswerUsages,
  findPersonUsages,
  findTaskUsages,
  type GameProjectData,
  peopleOf,
  type PersonUsage,
  type TaskUsage,
} from '@pixelrpg/engine'

import { type UsageOwnerRow, type UsageOwnersInput, usageOwnerLookup } from './usage-owner.model.ts'

/**
 * Everything whose conditions ask about `entityId` or what was answered there, each once. What
 * they ask about themself goes with them, so it is left out.
 */
export function askersFor(input: UsageOwnersInput, entityId: string): UsageOwnerRow[] {
  const isAnother = ({ owner }: Pick<PersonUsage, 'owner'>) => !(owner.kind === 'thing' && owner.id === entityId)
  return rowsOf(input, [
    ...findPersonUsages(input.project, input.maps).filter((usage) => usage.entityId === entityId && isAnother(usage)),
    ...findAnswerUsages(input.project, input.maps).filter(
      (usage) => usage.leaf.askedBy.kind === 'thing' && usage.leaf.askedBy.id === entityId && isAnother(usage),
    ),
  ])
}

/**
 * Lists and states that ask about somebody who is gone. A task has a row of
 * its own (`lostTaskRefs`), and nobody picked yet is `unfinishedThings`.
 */
export function askForNobody(input: UsageOwnersInput): UsageOwnerRow[] {
  const people = peopleOf(input.project, input.maps)
  return ownersOf(input, ({ entityId, owner }) => entityId !== '' && owner.kind !== 'task' && !people.has(entityId))
}

/** Lists and states that ask about a task that is gone; that of a task is in `lostTaskRefs` as well. */
export function askForGoneTasks(input: UsageOwnersInput): UsageOwnerRow[] {
  const tasks = new Set((input.project.tasks ?? []).map(({ id }) => id))
  const gone = findTaskUsages(input.project, input.maps).filter(
    ({ taskId, owner }) => taskId !== '' && owner.kind !== 'task' && !tasks.has(taskId),
  )
  return rowsOf(input, gone)
}

/** The ids conditions ask about, there or not. */
export function idsAskedFor(project: GameProjectData, maps: UsageOwnersInput['maps']): string[] {
  const askers = findAnswerUsages(project, maps).map(({ leaf }) =>
    leaf.askedBy.kind === 'thing' ? leaf.askedBy.id : '',
  )
  return [...findPersonUsages(project, maps).map(({ entityId }) => entityId), ...askers].filter((id) => id !== '')
}

function ownersOf(input: UsageOwnersInput, isMeant: (usage: PersonUsage) => boolean): UsageOwnerRow[] {
  return rowsOf(input, findPersonUsages(input.project, input.maps).filter(isMeant))
}

/** Each place once, however often it asks. */
export function rowsOf(
  input: UsageOwnersInput,
  usages: readonly (PersonUsage | TaskUsage | AnswerUsage)[],
): UsageOwnerRow[] {
  const places = new Map(
    usages.map((usage) => [JSON.stringify([usage.owner, usage.mapId, usage.placementId]), usage] as const),
  )
  return [...places.values()].map(usageOwnerLookup(input))
}
