import { type Condition, isDraftCondition } from './Condition.ts'
import { isLocalizedText, type LocalizedText } from './LocalizedText.ts'
import { isStableId, markedId, stableIdFromName } from './stable-id.ts'

/**
 * One thing there is to do in the game. Whether it is open or done is never
 * stored: both follow from the flags and the bag, so a task has nothing to
 * keep in step and an older save knows about it at once.
 */
export interface TaskData {
  /** Stable id (the key for edits and sync). Unique within the project. */
  id: string
  /** What there is to do, in the player's words. */
  title: LocalizedText
  /** A line of help below an open task. */
  note?: LocalizedText
  /** From when on the player knows about it. Absent = from the start. */
  showWhen?: Condition
  /** When it is done. */
  doneWhen: Condition
}

function hasWords(text: LocalizedText): boolean {
  return (typeof text === 'string' ? [text] : Object.values(text)).some((words) => words.trim().length > 0)
}

/** Why `value` is not a valid {@link TaskData}, or `null` when it is. */
export function taskError(value: unknown): string | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return 'not an object'
  const v = value as Record<string, unknown>
  if (!isStableId(v.id)) return 'id is required (letters, digits, - and _)'
  if (!isLocalizedText(v.title) || !hasWords(v.title)) return 'title is required'
  if (v.note !== undefined && !isLocalizedText(v.note)) return 'note must be text'
  if (v.showWhen !== undefined && !isDraftCondition(v.showWhen)) return 'showWhen is not a condition'
  if (!isDraftCondition(v.doneWhen)) return 'doneWhen is not a condition'
  return null
}

/** The id of the flag a task gets as its own; it stays when the task is renamed. */
export function taskFlagId(taskId: string): string {
  return `${taskId}-done`
}

/**
 * A new id for a task called `title`: no task uses it, and no flag has the id
 * of its own flag, so a task never takes over a flag another one left behind. `mark` as in
 * `markedId`.
 */
export function newTaskId(
  tasks: readonly { id: string }[],
  flags: readonly { id: string }[],
  title: string,
  mark?: string,
): string {
  const base = markedId(stableIdFromName(title.trim() || 'task', 'task'), mark)
  for (let n = 1; ; n++) {
    const id = n === 1 ? base : `${base.slice(0, 52)}-${n}`
    if (!tasks.some((task) => task.id === id) && !flags.some((flag) => flag.id === taskFlagId(id))) return id
  }
}

export function isTaskData(value: unknown): value is TaskData {
  return taskError(value) === null
}

/**
 * The entries of `list` that are valid, first occurrence of each id wins,
 * only the known fields copied: the same guard flags get, so a peer cannot
 * make the project unsaveable.
 */
export function sanitizeTasks(list: readonly unknown[]): TaskData[] {
  const seen = new Set<string>()
  const out: TaskData[] = []
  for (const task of list) {
    if (!isTaskData(task) || seen.has(task.id)) continue
    seen.add(task.id)
    const { id, title, note, showWhen, doneWhen } = task
    out.push({ id, title, ...(note !== undefined && { note }), ...(showWhen !== undefined && { showWhen }), doneWhen })
  }
  return out
}
