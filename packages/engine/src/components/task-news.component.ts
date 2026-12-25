import { Component } from 'excalibur'
import type { TaskStatus } from '../services/task-list.ts'

/** The line about a task that is on the screen, or was until something covered it. */
export interface TaskLine {
  readonly id: string
  readonly status: TaskStatus
  /** How long it has been there to read. */
  shownMs: number
}

/**
 * What the player has been told about the tasks in this run, on the session
 * singleton. Runtime only and never saved: a run begins knowing how things
 * stand. A door hands it on, so a change on the way out is told on the other
 * side and nothing is told twice.
 */
export class TaskNewsComponent extends Component {
  constructor(
    /** By task id, how it stood when the player last heard of it. */
    public readonly told: Map<string, TaskStatus>,
    public line: TaskLine | null = null,
    /** The tasks the player has known in this run, also when it is not shown any more. */
    public readonly known: Set<string> = new Set(
      [...told].flatMap(([id, status]) => (status === 'hidden' ? [] : [id])),
    ),
  ) {
    super()
  }
}
