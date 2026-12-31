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
  private readonly deletions = new WeakMap<Command, readonly EntityDeletion[]>()
  private readonly steps = new Map<string, readonly Command[]>()

  constructor(private readonly histories: () => EditHistories | undefined) {}

  /** `steps` are what the delete of all of `deletions` did, one for each map. */
  keep(deletions: readonly EntityDeletion[], steps: readonly Command[]): void {
    for (const step of steps) this.deletions.set(step, deletions)
    for (const { entity } of deletions) this.steps.set(entity.id, steps)
  }

  /** Whom the delete that `step` is a part of took away. */
  of(step: Command): readonly EntityDeletion[] | null {
    return this.deletions.get(step) ?? null
  }

  /**
   * The thing is back, so on no map there is anything of its delete left to
   * undo. `undone` stays: the arrow that took it back can do it again. Of those that went
   * together the others have no arrow then either: it would put this one there twice.
   */
  drop(entityId: string, undone?: Command): void {
    for (const step of this.steps.get(entityId) ?? []) {
      if (step !== undone) this.histories()?.drop(step)
    }
    this.steps.delete(entityId)
  }

  /** `steps` are none a map can undo or do again: what they are about has no entry in the Library. */
  leaveOut(steps: readonly (Command | null)[]): void {
    for (const step of steps) if (step) this.histories()?.drop(step)
  }

  /** Another game is open. */
  clear(): void {
    this.steps.clear()
  }
}
