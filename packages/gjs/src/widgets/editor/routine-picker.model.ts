// Pure model behind the routine picker: what a routine choice carries, and
// whether one may stand where it is offered. GTK-free (and gettext-free) so
// it can be specced; the widget side owns every translated string.

/** One routine as the picker knows it: the stored id, its name and what the rules read. */
export interface RoutineChoice {
  readonly value: string
  readonly label: string
  /** Itself and every routine it can reach (`routinesRunBy`). */
  readonly runs?: readonly string[]
  /** Nothing after a call of it ever happens (`routineEndsIn`). */
  readonly ends?: boolean
  /** Its list holds nothing yet. */
  readonly empty?: boolean
}

/**
 * Whether a call of `choice` would come back to `host`, the routine the list
 * belongs to (`null` for a thing's or an item's list): a run skips it.
 */
export function runsItself(choice: RoutineChoice, host: string | null): boolean {
  return host !== null && (choice.value === host || (choice.runs?.includes(host) ?? false))
}

/** The id of the routine already named `typed` (case-blind), so "New scene…" reuses it instead of duplicating. */
export function existingRoutineId(typed: string, routines: readonly RoutineChoice[]): string | null {
  const lower = typed.trim().toLowerCase()
  if (!lower) return null
  return routines.find((r) => r.label.toLowerCase() === lower)?.value ?? null
}
