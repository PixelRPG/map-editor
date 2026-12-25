// Pure model behind the routine picker: what a routine choice carries, and
// why one may not stand where it is offered. GTK-free (and gettext-free) so
// it can be specced; the widget side owns every translated string.

import type { ListPlace } from './action-list-path.model.ts'

/** One routine as the picker knows it: the stored id, its name and what the two rules read. */
export interface RoutineChoice {
  readonly value: string
  readonly label: string
  /** Running it can put a question on the screen (`routineMayAsk`). */
  readonly mayAsk?: boolean
  /** Itself and every routine it can reach (`routinesRunBy`). */
  readonly runs?: readonly string[]
  /** Nothing after a call of it ever happens (`routineEndsIn`). */
  readonly ends?: boolean
  /** Its list holds nothing yet. */
  readonly empty?: boolean
}

/** Why a call of a routine would be skipped by a run. */
export enum RoutineProblem {
  /** The list may not ask (an answer, an item's use) and the routine may. */
  Asks = 'asks',
  /** The list belongs to a routine the call would come back to. */
  RunsItself = 'runs-itself',
}

/**
 * What is wrong with calling `choice` from a list at `place`, or `null`.
 * `host` is the routine the list belongs to, `null` for a thing's or an
 * item's list.
 */
export function routineProblem(choice: RoutineChoice, place: ListPlace, host: string | null): RoutineProblem | null {
  if (host !== null && (choice.value === host || choice.runs?.includes(host))) return RoutineProblem.RunsItself
  if (!place.questions && choice.mayAsk) return RoutineProblem.Asks
  return null
}

/** The id of the routine already named `typed` (case-blind), so "New routine…" reuses it instead of duplicating. */
export function existingRoutineId(typed: string, routines: readonly RoutineChoice[]): string | null {
  const lower = typed.trim().toLowerCase()
  if (!lower) return null
  return routines.find((r) => r.label.toLowerCase() === lower)?.value ?? null
}
