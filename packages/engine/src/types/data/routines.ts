import type { ActionData } from './ActionData.ts'
import { actionListErrors } from './action-list.ts'
import { isStableId, stableIdFromName, unusedId } from './stable-id.ts'

/** A named action list the project keeps once, so several places can share it. */
export interface RoutineDefinition {
  /** Stable id (the key for references, edits and sync). Unique within the project. */
  id: string
  /** Editor-facing label; never shown to a player, so not a `LocalizedText`. */
  name: string
  /** Author-facing remark; never shown in the game. */
  note?: string
  actions: ActionData[]
}

/** Why `value` is not a valid {@link RoutineDefinition}, or `null` when it is. */
export function routineError(value: unknown): string | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return 'not an object'
  const v = value as Record<string, unknown>
  if (!isStableId(v.id)) return 'id is required (letters, digits, - and _)'
  if (typeof v.name !== 'string' || v.name.trim().length === 0) return 'name is required'
  if (v.note !== undefined && typeof v.note !== 'string') return 'note must be text'
  if (!Array.isArray(v.actions)) return 'actions must be a list'
  return actionListErrors(v.actions)[0] ?? null
}

export function isRoutineDefinition(value: unknown): value is RoutineDefinition {
  return routineError(value) === null
}

/**
 * The entries of `list` that are valid, first occurrence of each id wins,
 * only the known fields copied — the same guard items get, so a peer
 * cannot make the project unsaveable.
 */
export function sanitizeRoutines(list: readonly unknown[]): RoutineDefinition[] {
  const seen = new Set<string>()
  const out: RoutineDefinition[] = []
  for (const routine of list) {
    if (!isRoutineDefinition(routine) || seen.has(routine.id)) continue
    seen.add(routine.id)
    out.push({
      id: routine.id,
      name: routine.name,
      ...(routine.note !== undefined ? { note: routine.note } : {}),
      actions: JSON.parse(JSON.stringify(routine.actions)) as ActionData[],
    })
  }
  return out
}

/** The id a routine called `name` would get, see {@link stableIdFromName}. */
export function routineIdFromName(name: string): string {
  return stableIdFromName(name, 'routine')
}

/** A new id for a routine called `name` that no entry of `list` uses. */
export function newRoutineId(list: readonly RoutineDefinition[], name: string): string {
  return unusedId(list, routineIdFromName(name.trim() || 'routine'))
}
