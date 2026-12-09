// Pure options behind the map sidebar's music row: "No music" first, then the
// project's music sounds. GTK-free and gettext-free so it can be unit-tested.

export interface MusicChoice {
  /** The bank sound id, or `''` for "No music". */
  readonly value: string
  readonly label: string
}

/** A bank sound as the picker needs it: its id, shown name and whether it is music. */
export interface MusicSource {
  readonly id: string
  readonly label: string
  readonly isMusic: boolean
}

/**
 * "No music" first, then every music sound. A map that names a sound the bank no
 * longer has keeps its row, marked missing, so the picker never lies about it.
 */
export function musicChoices(
  sources: readonly MusicSource[],
  current: string | null,
  labels: { none: string; missing: string },
): MusicChoice[] {
  const out: MusicChoice[] = [{ value: '', label: labels.none }]
  for (const s of sources) if (s.isMusic) out.push({ value: s.id, label: s.label })
  if (current && !out.some((c) => c.value === current)) out.push({ value: current, label: labels.missing })
  return out
}

/** Index of `current` in `choices` (`''`/null = "No music"), 0 when unknown. */
export function musicChoiceIndex(choices: readonly MusicChoice[], current: string | null): number {
  const i = choices.findIndex((c) => c.value === (current ?? ''))
  return i < 0 ? 0 : i
}
