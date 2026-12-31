import type { CheckupFact, CheckupRow } from './game-checkup.model.ts'
import type { UsageOwnerRow } from './usage-owner.model.ts'

/** Findings that say no more than who it is about, and how many more are like that. */
type OwnersKind = Extract<
  CheckupFact['kind'],
  | 'asks-for-nobody'
  | 'asks-for-absent'
  | 'asks-for-gone-task'
  | 'asks-for-gone-answer'
  | 'asks-for-gold'
  | 'needs-gone-thing'
>

/** The same for somebody on a map, named with the map. */
type PlacedKind = Extract<
  CheckupFact['kind'],
  | 'half-enemy-here'
  | 'out-of-reach'
  | 'without-words'
  | 'empty-line'
  | 'never-lifted'
  | 'gold-in-vain'
  | 'seen-at-start'
>

/** A row about several opens to name each; one about a single place leads there itself. */
export const ifSeveral = (places: readonly UsageOwnerRow[]): Pick<CheckupRow, 'places'> =>
  places.length > 1 ? { places } : {}

/** The one hint about all of `owners`, which names the first; none when there are none. */
export function ownersRow(kind: OwnersKind, owners: readonly UsageOwnerRow[] = []): CheckupRow[] {
  const [owner, ...others] = owners
  if (!owner) return []
  const fact = { kind, owner, others: others.length }
  return [{ id: kind, fact, severity: 'hint', link: owner.link, ...ifSeveral(owners) }]
}

/** The same about `places` on maps. */
export function placedRow(kind: PlacedKind, places: readonly UsageOwnerRow[]): CheckupRow[] {
  const [first, ...others] = places
  if (!first) return []
  const fact = { kind, name: first.ownerName, mapName: first.mapName ?? '', others: others.length }
  return [{ id: kind, fact, severity: 'hint', link: first.link, ...ifSeveral(places) }]
}
