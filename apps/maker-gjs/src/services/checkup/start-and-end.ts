import type { Lacking } from '../mend-library.ts'
import type { EndFinding } from '../reach/end-finding.ts'
import { endBeside, type StartAnswer, startRow, startToTell } from '../reach/start-shut-in.ts'
import type { WalledIn } from '../walled-in.ts'
import type { CheckupRow } from './row.ts'
import type { MapNames } from './rows.ts'

/** What the walk through the game found out (`walkAnswers`). */
export interface StartAndEndInput {
  /** What is wrong with the place where the game begins (`startShutIn`). */
  readonly start?: StartAnswer | null
  /** That the game cannot be finished, and why, that it has no end yet, or a gate that never opens (`endFinding`). */
  readonly noEnd?: EndFinding | null
  /** Who may be gone with something that is needed (`goneFinding`). */
  readonly goneTooEarly?: CheckupRow | null
  /** Gates one holds open for another, and what stops whoever plays alone (`severalFinding`). */
  readonly forSeveral?: readonly CheckupRow[]
  /** People with walls or water on every tile around them (`outOfReach`). */
  readonly outOfReach?: Lacking['placed']
  /** Gates and doors with walls in the hero's way (`walledIn`). */
  readonly walledIn?: readonly WalledIn[]
}

/**
 * The rows about the start and the end, and what is told of the end. That row says more
 * than those about the same gate, item or map, so they stay out.
 */
export function startAndEnd(input: StartAndEndInput, names: MapNames): { rows: CheckupRow[]; end: EndFinding | null } {
  const start = startToTell(input.start, [...(input.walledIn ?? []), ...(input.outOfReach ?? [])])
  const end = endBeside(start, input.noEnd)
  const rows = [start && startRow(start, names.of), end?.row, end?.shut, input.goneTooEarly]
  return { rows: [...rows.filter((row) => !!row), ...(input.forSeveral ?? [])], end }
}
