import type { Command, EditHistories } from '@pixelrpg/engine'

import type { EntityDeletion } from './entity-deletion.ts'

/**
 * What a delete in the Library is on the maps it took the thing off: the
 * newest step of each, like a stroke or a move. So the arrow on such a map
 * brings the thing back while nothing else was done there since. On a map
 * where it never stood the arrow keeps to what was done there. A friend's
 * delete comes as their edit and is no step here.
 */
export class DeletionSteps {
  private readonly deletions = new WeakMap<Command, EntityDeletion>()
  private readonly steps = new Map<string, readonly Command[]>()

  constructor(private readonly histories: () => EditHistories | undefined) {}

  /** `steps` are what `deletion` did, one for each map. */
  keep(deletion: EntityDeletion, steps: readonly Command[]): void {
    for (const step of steps) this.deletions.set(step, deletion)
    this.steps.set(deletion.entity.id, steps)
  }

  /** The delete that `step` is a part of. */
  of(step: Command): EntityDeletion | null {
    return this.deletions.get(step) ?? null
  }

  /**
   * The thing is back, so on no map there is anything of its delete left to
   * undo. `undone` stays: the arrow that took it back can do it again.
   */
  drop(entityId: string, undone?: Command): void {
    for (const step of this.steps.get(entityId) ?? []) {
      if (step !== undone) this.histories()?.drop(step)
    }
    this.steps.delete(entityId)
  }

  /** Another game is open. */
  clear(): void {
    this.steps.clear()
  }
}
