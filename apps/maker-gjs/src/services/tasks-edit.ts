import {
  effectiveGameSystems,
  effectiveLanguages,
  type FlagData,
  type GameProjectData,
  isCondition,
  newTaskId,
  newText,
  resolveText,
  type TaskData,
  taskFlagId,
  textLanguages,
} from '@pixelrpg/engine'

import type { UndoOffer } from './undo-toasts.ts'

/** The game system a list of tasks needs to be seen by a player. */
export const TASKS = 'tasks'

/** The slice of the `ProjectStore` tasks are edited through. */
export interface TaskStore {
  readonly data: Pick<GameProjectData, 'gameSystems' | 'languages' | 'plainTextLanguage'> | null | undefined
  idMark(): string | undefined
  tasks(): readonly TaskData[]
  flags(): readonly FlagData[]
  upsertTask(task: TaskData): unknown
  removeTask(taskId: string): TaskData | null
  orderTasks(taskIds: string[]): boolean
  upsertFlag(flag: FlagData): unknown
  removeFlag(flagId: string): { removed: boolean; previous?: FlagData }
  setGameSystemEnabled(id: string, enabled: boolean): void
}

/** The window's side of deleting a task: a toast with Undo. */
export interface TaskRemoveHost {
  reportTaskRemoved(title: string, offer: UndoOffer): void
}

/** What the flag of a task called `title` is named; the words are the caller's. */
export type TaskFlagName = (title: string) => string

export function tasksOn(project: Pick<GameProjectData, 'gameSystems'>): boolean {
  return effectiveGameSystems(project).some(({ id }) => id === TASKS)
}

/**
 * The name of a task's flag in every language the app speaks: a friend with
 * another language may have made the task. `tasks-edit.spec` holds it to the
 * catalogues.
 */
export const TASK_FLAG_NAMES: readonly string[] = ['%s: done', '%s: erledigt']

/** Whether nobody has renamed the flag of the task called `title`. */
function hasItsOwnName(flag: FlagData, title: string, flagName: TaskFlagName): boolean {
  return flag.name === flagName(title) || TASK_FLAG_NAMES.some((made) => flag.name === made.replace('%s', () => title))
}

/** The title as the author reads it: in the project's own language. */
export function taskTitle(task: Pick<TaskData, 'title'>, project: Pick<GameProjectData, 'languages'>): string {
  const { default: locale } = effectiveLanguages(project.languages)
  return resolveText(task.title, locale, locale)
}

/**
 * A task from its title alone. It waits for an item that is still to be
 * chosen, because "bring me this" is what most tasks say, and it has a flag of
 * its own for one that is done some other way. The first one also switches
 * tasks on, or no player would ever see it. `null` when there is no title or
 * no project.
 */
export function createTask(
  store: TaskStore,
  title: string,
  flagName: TaskFlagName,
): { taskId: string; turnedOn: boolean } | null {
  const data = store.data
  const words = title.trim()
  if (!data || !words) return null
  const turnedOn = store.tasks().length === 0 && !tasksOn(data)
  const taskId = newTaskId(store.tasks(), store.flags(), words, store.idMark())
  const flag = taskFlagId(taskId)
  // The flag first: a peer must never hold a task whose flag is still on its way.
  store.upsertFlag({ id: flag, name: flagName(words), kind: 'yes-no', initial: false, scope: 'game' })
  store.upsertTask({
    id: taskId,
    title: newText(words, textLanguages(data)),
    doneWhen: { type: 'has-item', itemId: '' },
  })
  if (turnedOn) store.setGameSystemEnabled(TASKS, true)
  return { taskId, turnedOn }
}

/**
 * Store an edit of a task that exists. An empty title never reaches the file:
 * the format refuses it, and that would hold back every later save. The flag
 * of the task stays; its name follows the title as long as nobody renamed it.
 */
export function saveTask(store: TaskStore, task: TaskData, flagName: TaskFlagName): boolean {
  const data = store.data
  const previous = store.tasks().find(({ id }) => id === task.id)
  if (!data || !previous) return false
  const title = taskTitle(task, data).trim()
  if (!title) return false
  store.upsertTask(task)
  const before = taskTitle(previous, data).trim()
  const flag = store.flags().find(({ id }) => id === taskFlagId(task.id))
  if (flag && title !== before && hasItsOwnName(flag, before, flagName)) {
    store.upsertFlag({ ...flag, name: flagName(title) })
  }
  return true
}

/**
 * The author is done with a task's page. When the task now waits for something
 * else, the flag it was made with goes: it would stay in every list of flags
 * and never be set. Not while the page is open, where somebody may still pick
 * it again, and not one that has a name of its own or is used elsewhere (the
 * store refuses that removal).
 */
export function dropLeftoverFlag(store: TaskStore, taskId: string, flagName: TaskFlagName): void {
  const { data } = store
  const task = store.tasks().find(({ id }) => id === taskId)
  const flag = store.flags().find(({ id }) => id === taskFlagId(taskId))
  if (!data || !task || !flag || !isCondition(task.doneWhen)) return
  if (hasItsOwnName(flag, taskTitle(task, data).trim(), flagName)) store.removeFlag(flag.id)
}

/** One place up (`-1`) or down (`1`) in the author's order. */
export function moveTask(store: TaskStore, taskId: string, by: -1 | 1): boolean {
  const ids = store.tasks().map(({ id }) => id)
  const at = ids.indexOf(taskId)
  const to = at + by
  if (at < 0 || to < 0 || to >= ids.length) return false
  ;[ids[at], ids[to]] = [ids[to], ids[at]]
  return store.orderTasks(ids)
}

/**
 * Delete a task at once and offer Undo. Its own flag goes with it unless
 * something else uses it (the store refuses that removal). Undo brings both
 * back and puts the task behind the one it followed, leaving what others
 * moved in the meantime where it is.
 */
export function removeTaskWithUndo(store: TaskStore, host: TaskRemoveHost, taskId: string): boolean {
  const data = store.data
  const before = store.tasks().map(({ id }) => id)
  const task = data ? store.removeTask(taskId) : null
  if (!data || !task) return false
  const flag = store.removeFlag(taskFlagId(taskId))
  const flagGone = flag.removed ? flag.previous : undefined
  host.reportTaskRemoved(taskTitle(task, data), {
    undo: () => {
      if (flagGone) store.upsertFlag(flagGone)
      store.upsertTask(task)
      const ids = store.tasks().flatMap(({ id }) => (id === taskId ? [] : [id]))
      const earlier = before.slice(0, before.indexOf(taskId)).findLast((id) => ids.includes(id))
      ids.splice(earlier === undefined ? 0 : ids.indexOf(earlier) + 1, 0, taskId)
      store.orderTasks(ids)
    },
    left: () =>
      JSON.stringify([
        store.tasks().some(({ id }) => id === taskId),
        flagGone && store.flags().some(({ id }) => id === flagGone.id),
      ]),
  })
  return true
}
