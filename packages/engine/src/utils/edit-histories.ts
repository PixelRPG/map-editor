import type { Command } from '../commands/types.ts'
import { UndoStackComponent } from '../components/undo-stack.component.ts'

/** How many steps one map keeps. */
export const MAX_STEPS = 200

/**
 * How many values the steps of all maps may hold together. A step that paints
 * a cell holds about twelve, so this is 120,000 cells: 200 fills of a whole map
 * of 30 x 20.
 */
export const MAX_VALUES = 1_500_000

/** What the project has now. A step may be older than the removal of a sheet or a kind of thing. */
export interface ProjectContent {
  hasSheet(id: string): boolean
  hasEntity(id: string): boolean
}

/** A command and the map it changes. */
export interface JoinedCommand {
  readonly mapId: string
  readonly command: Command
}

/**
 * What can be undone and done again on each map of one open project. It
 * outlives the scene and the engine a map is shown in; whoever has the project
 * open owns it. When it grows past its limits, the oldest steps go, first
 * those of the map that was left longest ago.
 */
export class EditHistories {
  /** By map id, the one opened last at the end. A scene shows the very stack that is in here. */
  private readonly stacks = new Map<string, UndoStackComponent>()
  /** What undo and redo of a step take along, by the command that is on the stack. */
  private readonly joined = new WeakMap<Command, readonly JoinedCommand[]>()
  private readonly sizes = new WeakMap<Command, number>()

  constructor(
    private readonly limits: { steps: number; values: number } = { steps: MAX_STEPS, values: MAX_VALUES },
    readonly project: ProjectContent = { hasSheet: () => true, hasEntity: () => true },
  ) {}

  /** The stack of a map that is being opened. */
  open(mapId: string): UndoStackComponent {
    const stack = this.stacks.get(mapId) ?? new UndoStackComponent()
    this.stacks.delete(mapId)
    this.stacks.set(mapId, stack)
    return stack
  }

  /** A step that was made on a map no engine shows. It can be undone there once the map is open. */
  record(mapId: string, command: Command): void {
    const stack = this.stacks.get(mapId) ?? new UndoStackComponent()
    this.stacks.set(mapId, stack)
    stack.commands = [...stack.commands.slice(0, stack.cursor), command]
    stack.cursor = stack.commands.length
  }

  /** The step an undo on this map would take back. */
  newest(mapId: string): Command | null {
    const stack = this.stacks.get(mapId)
    return stack?.commands[stack.cursor - 1] ?? null
  }

  /** The newest step of a map no engine shows was undone. */
  stepBack(mapId: string): void {
    const stack = this.stacks.get(mapId)
    if (stack) stack.cursor = Math.max(0, stack.cursor - 1)
  }

  /** `step` is no step of its map any more: what it did was taken back another way. */
  drop(step: Command): void {
    for (const stack of this.stacks.values()) {
      const at = stack.commands.indexOf(step)
      if (at < 0) continue
      stack.commands.splice(at, 1)
      if (at < stack.cursor) stack.cursor -= 1
    }
  }

  /** The map is gone; another one may get its id. */
  forget(mapId: string): void {
    this.stacks.delete(mapId)
  }

  joinedTo(step: Command): readonly JoinedCommand[] {
    return this.joined.get(step) ?? []
  }

  /** Make `part` belong to `step`, and no longer a step of its own map. */
  join(step: Command, part: JoinedCommand): void {
    this.drop(part.command)
    this.joined.set(step, [...this.joinedTo(step), part])
  }

  /** Let go of the oldest steps past the limits, and answer them. The newest one stays, however large it is. */
  trim(): JoinedCommand[] {
    const gone: JoinedCommand[] = []
    let values = 0
    for (const [mapId, stack] of this.stacks) {
      while (stack.commands.length > this.limits.steps) {
        gone.push(...dropOldest(stack).map((command) => ({ mapId, command })))
      }
      for (const command of stack.commands) values += this.sizeOf(command)
    }
    const newest = [...this.stacks.values()].at(-1)
    for (const [mapId, stack] of this.stacks) {
      const keep = stack === newest ? 1 : 0
      while (values > this.limits.values && stack.commands.length > keep) {
        for (const command of dropOldest(stack)) {
          values -= this.sizeOf(command)
          gone.push({ mapId, command })
        }
      }
    }
    return gone
  }

  private sizeOf(command: Command): number {
    let size = this.sizes.get(command)
    if (size === undefined) {
      size = countValues(command.payload)
      this.sizes.set(command, size)
    }
    return size
  }
}

/** A step cannot be done again without the ones before it, so with nothing done all of them go. */
function dropOldest(stack: UndoStackComponent): readonly Command[] {
  const gone = stack.commands.splice(0, stack.cursor > 0 ? 1 : stack.commands.length)
  stack.cursor = Math.max(0, stack.cursor - 1)
  return gone
}

function countValues(value: unknown): number {
  if (value === null || typeof value !== 'object') return 1
  let count = 1
  for (const inner of Object.values(value)) count += countValues(inner)
  return count
}
