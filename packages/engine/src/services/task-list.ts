import type { GameSaveRecord } from '../components/game-save-state.component.ts'
import { evaluateCondition } from '../types/data/Condition.ts'
import type { TaskData } from '../types/data/TaskData.ts'
import { runConditionState } from './run-condition-state.ts'

/** `hidden`: the player does not know about it yet, even if it is done already. */
export type TaskStatus = 'hidden' | 'open' | 'done'

/**
 * How each task stands for `playerId`, by task id. The bag is the player's
 * own, as for a question asked in a scene: the list is what THEY have to do.
 *
 * What was done once stays done (`PlayerRecord.doneTasks`), whatever became of
 * the thing that did it: a ticket is brought to be given away. One of `known`
 * can be done as well while it is not shown: "Bring the fish" that shows as long
 * as one has the fish ends in the moment it is handed over.
 */
export function taskStatuses(
  tasks: readonly TaskData[],
  record: GameSaveRecord | null | undefined,
  playerId: string,
  known: ReadonlySet<string> = new Set(),
): Map<string, TaskStatus> {
  const state = runConditionState(record, null, playerId)
  const wasDone = record?.players[playerId]?.doneTasks ?? []
  return new Map(
    tasks.map(({ id, showWhen, doneWhen }) => {
      if (wasDone.includes(id)) return [id, 'done']
      const isDone = evaluateCondition(doneWhen, state)
      const isShown = showWhen === undefined || evaluateCondition(showWhen, state)
      if (!isShown && !(isDone && known.has(id))) return [id, 'hidden']
      return [id, isDone ? 'done' : 'open']
    }),
  )
}

/** The tasks the player knows about: the open ones first, then the done ones, each in the author's order. */
export function shownTasks(
  tasks: readonly TaskData[],
  statuses: ReadonlyMap<string, TaskStatus>,
): { readonly task: TaskData; readonly isDone: boolean }[] {
  const known = tasks.map((task) => ({ task, status: statuses.get(task.id) ?? 'hidden' }))
  return (['open', 'done'] as const).flatMap((wanted) =>
    known.filter(({ status }) => status === wanted).map(({ task }) => ({ task, isDone: wanted === 'done' })),
  )
}
