import {
  type AnswerUsage,
  type ConditionUsage,
  conditionLeaves,
  effectiveGameSystems,
  findAnswerUsages,
  findPersonUsages,
  findPlayersUsages,
  findTaskUsages,
  type GameProjectData,
  peopleOf,
  type PersonUsage,
  playersOf,
  type TaskUsage,
} from '@pixelrpg/engine'

import { conditionCan } from './condition-can.ts'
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

/**
 * Lists and states that wait for somebody who is in the Library and on no map:
 * nobody can talk to them, and they never come along. "Delete" on a map takes
 * only the one who stands there. A task that is done by it has a row of its own
 * (`tasksNeverDone`).
 */
export function askForAbsent(
  input: UsageOwnersInput & { readonly project: Pick<GameProjectData, 'maps' | 'playerActorId'> },
): UsageOwnerRow[] {
  const loaded = new Set(input.maps.map(({ id }) => id))
  // A map that did not load still has its people.
  if (input.project.maps.some(({ id }) => !loaded.has(id))) return []
  const onMaps = new Set(input.maps.flatMap(({ objectPlacements = [] }) => objectPlacements.map(({ defId }) => defId)))
  const absent = new Set((input.project.entityLibrary ?? []).map(({ id }) => id).filter((id) => !onMaps.has(id)))
  absent.delete(input.project.playerActorId ?? '')
  // Who is on no map either asks nothing yet.
  const isAsker = ({ owner }: PersonUsage) => owner.kind === 'thing' && absent.has(owner.id)
  return ownersOf(input, (usage) => usage.owner.kind !== 'task' && absent.has(usage.entityId) && !isAsker(usage))
}

/** Lists and states that ask about a task that is gone; that of a task is in `lostTaskRefs` as well. */
export function askForGoneTasks(input: UsageOwnersInput): UsageOwnerRow[] {
  const tasks = new Set((input.project.tasks ?? []).map(({ id }) => id))
  const gone = findTaskUsages(input.project, input.maps).filter(
    ({ taskId, owner }) => taskId !== '' && owner.kind !== 'task' && !tasks.has(taskId),
  )
  return rowsOf(input, gone)
}

/** Whatever waits for more to play than can, so it never holds, with how many the first of them waits for. */
export interface TooManyAskedFor {
  readonly atLeast: number
  /** How many can play. */
  readonly players: number
  readonly owners: readonly UsageOwnerRow[]
}

/** Lists, states and tasks that wait for more to play than can. One that has another way to hold is left out. */
export function askForTooMany(
  input: UsageOwnersInput & { readonly project: Pick<GameProjectData, 'gameSystems'> },
): TooManyAskedFor | null {
  const players = playersOf(input.project)
  // While tasks are switched off they sleep.
  const hasTasks = effectiveGameSystems(input.project).some(({ id }) => id === 'tasks')
  const tooMany = findPlayersUsages(input.project, input.maps).filter(
    ({ condition, owner }) =>
      (owner.kind !== 'task' || hasTasks) &&
      !conditionCan(condition, (leaf) => !('atLeast' in leaf) || leaf.equals === false || leaf.atLeast <= players),
  )
  const [first] = tooMany
  if (!first) return null
  const wanted = conditionLeaves(first.condition).flatMap((leaf) =>
    'atLeast' in leaf && leaf.equals !== false ? [leaf.atLeast] : [],
  )
  return { atLeast: Math.max(...wanted), players, owners: rowsOf(input, tooMany) }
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
  usages: readonly (PersonUsage | TaskUsage | AnswerUsage | ConditionUsage)[],
): UsageOwnerRow[] {
  const places = new Map(
    usages.map((usage) => [JSON.stringify([usage.owner, usage.mapId, usage.placementId]), usage] as const),
  )
  return [...places.values()].map(usageOwnerLookup(input))
}
