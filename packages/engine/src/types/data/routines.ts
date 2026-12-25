import { type ActionData, blockBodies } from './ActionData.ts'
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

/** A new id for a routine called `name` that no entry of `list` uses; `mark` as in `markedId`. */
export function newRoutineId(list: readonly RoutineDefinition[], name: string, mark?: string): string {
  return unusedId(list, routineIdFromName(name.trim() || 'routine'), mark)
}

/**
 * Whether running `routineId` can put a question on the screen: an `ask`
 * or an `open-bag` anywhere in it, or in a routine it calls. A place that
 * may not ask (an answer, an item's use) may not call such a routine
 * either; the sequencer refuses the call by this very function, so an
 * editor that asks it first never offers what a run would skip.
 *
 * It reads the lists, not a run, so an `ask` behind a condition counts.
 * An unknown routine asks nothing, and a ring of calls is walked once.
 */
export function routineMayAsk(routines: readonly RoutineDefinition[], routineId: string): boolean {
  const seen = new Set<string>()
  const listMayAsk = (list: readonly ActionData[]): boolean =>
    list.some((action) => {
      if (action.type === 'ask' || action.type === 'open-bag') return true
      if (action.type === 'call-routine') return mayAsk(action.routineId)
      return blockBodies(action).some(listMayAsk)
    })
  const mayAsk = (id: string): boolean => {
    if (seen.has(id)) return false
    seen.add(id)
    return listMayAsk(routines.find((r) => r.id === id)?.actions ?? [])
  }
  return mayAsk(routineId)
}

/**
 * `routineId` itself and every routine running it can reach, through calls
 * in blocks and in the routines it calls. A call from routine `host` to
 * `routineId` would run a routine inside itself exactly when this holds
 * `host`, which the sequencer refuses at run time; an editor asks here
 * before offering the call. A ring of calls is walked once.
 */
export function routinesRunBy(routines: readonly RoutineDefinition[], routineId: string): string[] {
  const seen = new Set<string>()
  const walk = (list: readonly ActionData[]): void => {
    for (const action of list) {
      if (action.type === 'call-routine') visit(action.routineId)
      else blockBodies(action).forEach(walk)
    }
  }
  const visit = (id: string): void => {
    if (!id || seen.has(id)) return
    seen.add(id)
    walk(routines.find((r) => r.id === id)?.actions ?? [])
  }
  visit(routineId)
  return [...seen]
}
