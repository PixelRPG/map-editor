import type { Command } from '@pixelrpg/engine'

import { stepWithDeletion } from './entity-deletion.ts'
import type { ProjectStore } from './project-store.ts'

/**
 * One step back or forward on the open map, with what belongs to it beside the maps: a thing that was deleted in the
 * Library, or a name that was given there. `go` does the part on the maps.
 */
export function stepWithLibrary<T>(
  store: ProjectStore,
  which: 'undo' | 'redo',
  step: Command | null,
  go: () => T,
): T | null {
  return stepWithDeletion(store, which, step, () => (step ? store.steps.take(which, step, go) : go()))
}
