import type { RoutineDefinition, RoutineUsage } from '@pixelrpg/engine'

/** What a successful routine edit hands back: the entry it replaced, i.e. the undo step. */
export interface RoutineEditResult {
  /** The routine as stored now. */
  routine: RoutineDefinition
  /** The routine before, or `null` when it was created (undo = remove it). */
  previous: RoutineDefinition | null
}

/** Why a removal was refused, or what to put back to undo it. */
export type RoutineRemoveResult =
  | { removed: true; previous: RoutineDefinition }
  | { removed: false; reason: 'unknown' }
  | { removed: false; reason: 'in-use'; usage: RoutineUsage[] }

/** The slice of the `ProjectStore` routines are edited through. */
export interface RoutineStore {
  routines(): readonly RoutineDefinition[]
  upsertRoutine(routine: RoutineDefinition): RoutineEditResult | null
  removeRoutine(routineId: string): RoutineRemoveResult
}

/** The window's side of removing a routine: a toast whose Undo runs `undo`, or a refusal. */
export interface RoutineRemoveHost {
  reportRoutineRemoved(name: string, undo: () => void): void
  reportRoutineInUse(name: string, count: number): void
}

/** Remove a routine at once and offer Undo, or say why it stays: the store refuses one something still calls. */
export function removeRoutineWithUndo(
  store: RoutineStore,
  host: RoutineRemoveHost,
  routineId: string,
): RoutineRemoveResult {
  const held = store.routines().find((r) => r.id === routineId)
  const result = store.removeRoutine(routineId)
  if (result.removed) {
    const previous = result.previous
    host.reportRoutineRemoved(previous.name, () => {
      store.upsertRoutine(previous)
    })
  } else if ('reason' in result && result.reason === 'in-use') {
    host.reportRoutineInUse(held?.name ?? routineId, result.usage.length)
  }
  return result
}
