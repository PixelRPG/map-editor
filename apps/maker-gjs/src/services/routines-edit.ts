import type { RoutineDefinition, RoutineUsage } from '@pixelrpg/engine'

import type { DeletedParts } from './deleted-parts.ts'
import type { UndoOffer } from './undo-toasts.ts'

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
  readonly deleted: Pick<DeletedParts, 'keep' | 'drop'>
}

/** The window's side of removing a routine: a toast with Undo, or a refusal. */
export interface RoutineRemoveHost {
  reportRoutineRemoved(name: string, offer: UndoOffer): void
  reportRoutineInUse(name: string, count: number): void
}

/**
 * Store an edit of a routine that exists. A late edit of a removed one (or of
 * a project that was swapped away) is dropped, never a way to create it.
 */
export function saveRoutine(store: RoutineStore, routine: RoutineDefinition): RoutineEditResult | null {
  const stored = store.routines().find((r) => r.id === routine.id)
  if (!stored) return null
  // The page sends all it knows, so only what it does not know comes from the stored one.
  const { note: _note, ...others } = stored
  return store.upsertRoutine({ ...others, ...routine })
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
    store.deleted.keep({ kind: 'routine', routine: previous })
    host.reportRoutineRemoved(previous.name, {
      undo: () => {
        if (store.upsertRoutine(previous)) store.deleted.drop('routine', routineId)
      },
      left: () => store.routines().some((routine) => routine.id === routineId),
    })
  } else if ('reason' in result && result.reason === 'in-use') {
    host.reportRoutineInUse(held?.name ?? routineId, result.usage.length)
  }
  return result
}
