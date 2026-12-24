import type { LocalizedText } from '@pixelrpg/engine'

// Pure list reducers behind the list-of-texts row: GTK-free so the edit
// operations (add / remove / reorder / replace a line) are unit-testable.
// Each returns a new array and never touches its input.

/** Append a blank line. Kept in the data while it is typed into; the game skips it. */
export function addLine(lines: readonly LocalizedText[]): LocalizedText[] {
  return [...lines, '']
}

export function removeLine(lines: readonly LocalizedText[], index: number): LocalizedText[] {
  return lines.filter((_line, i) => i !== index)
}

/** Replace line `index` wholesale (its wording in every language). */
export function replaceLine(lines: readonly LocalizedText[], index: number, text: LocalizedText): LocalizedText[] {
  return lines.map((line, i) => (i === index ? text : line))
}

/** Move the line at `from` so it ends up at `to` (clamped); a no-op copy when out of range. */
export function moveLine(lines: readonly LocalizedText[], from: number, to: number): LocalizedText[] {
  const next = lines.slice()
  if (from < 0 || from >= next.length) return next
  const [line] = next.splice(from, 1)
  next.splice(Math.max(0, Math.min(to, next.length)), 0, line)
  return next
}
