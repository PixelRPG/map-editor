// Pure model behind the flag picker: the list a flag choice offers, and
// how a choice is read. GTK-free (and gettext-free) so it can be specced;
// the caller owns every translated string.

/** One flag as the picker lists it: the stored id and the name shown. */
export interface FlagChoice {
  value: string
  label: string
  /** Each thing has its own of it, like "Door is open": no part of the story. */
  own?: boolean
}

export interface FlagPickerLabels {
  /** The name of a flag each thing has for itself. */
  own(label: string): string
}

/** What a flag picker lists: the project's flags by name, and after them those every door or chest has for itself. */
export function flagPickerOptions(flags: readonly FlagChoice[], labels: FlagPickerLabels): FlagChoice[] {
  const own = flags.filter((flag) => flag.own).map(({ value, label }) => ({ value, label: labels.own(label) }))
  return [...flags.filter((flag) => !flag.own), ...own]
}

/** A flag's name for display; an id the project lost reads `missing`, never the raw id. */
export function flagDisplayName(flags: readonly FlagChoice[], id: string, missing: string): string {
  return flags.find((f) => f.value === id)?.label ?? missing
}

/** The name typed into the "New…" dialog, trimmed; `null` when it is empty or already a flag's name. */
export function cleanNewFlagName(typed: string, flags: readonly FlagChoice[]): string | null {
  const name = typed.trim()
  if (!name) return null
  const lower = name.toLowerCase()
  if (flags.some((f) => f.label.toLowerCase() === lower)) return null
  return name
}

/** The id of the flag already named `typed` (case-blind), so "New…" reuses it instead of duplicating. */
export function existingFlagId(typed: string, flags: readonly FlagChoice[]): string | null {
  const lower = typed.trim().toLowerCase()
  if (!lower) return null
  return flags.find((f) => f.label.toLowerCase() === lower)?.value ?? null
}
