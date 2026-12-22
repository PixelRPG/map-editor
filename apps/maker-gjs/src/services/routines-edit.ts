import type { RoutineDefinition } from '@pixelrpg/engine'

/** What a successful routine edit hands back: the entry it replaced, i.e. the undo step. */
export interface RoutineEditResult {
  /** The routine as stored now. */
  routine: RoutineDefinition
  /** The routine before, or `null` when it was created (undo = remove it). */
  previous: RoutineDefinition | null
}

/** Why a removal did nothing, or what to put back to undo it. */
export type RoutineRemoveResult = { removed: true; previous: RoutineDefinition } | { removed: false; reason: 'unknown' }

/** The slice of the `ProjectStore` routines are edited through. */
export interface RoutineStore {
  routines(): readonly RoutineDefinition[]
  upsertRoutine(routine: RoutineDefinition): RoutineEditResult | null
  removeRoutine(routineId: string): RoutineRemoveResult
}

/** The window's side of removing a routine: a toast whose Undo runs `undo`. */
export interface RoutineRemoveHost {
  reportRoutineRemoved(name: string, undo: () => void): void
}

/** Remove a routine at once and offer Undo. */
export function removeRoutineWithUndo(
  store: RoutineStore,
  host: RoutineRemoveHost,
  routineId: string,
): RoutineRemoveResult {
  const result = store.removeRoutine(routineId)
  if (result.removed) {
    const previous = result.previous
    host.reportRoutineRemoved(previous.name, () => {
      store.upsertRoutine(previous)
    })
  }
  return result
}
