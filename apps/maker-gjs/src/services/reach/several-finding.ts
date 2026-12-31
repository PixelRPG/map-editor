import type { CheckupRow } from '../game-checkup.model.ts'
import { type UsageOwnersInput, usageOwnerLookup } from '../usage-owner.model.ts'
import type { ForSeveral, GateAndPlate } from './for-several.ts'

/** What the Checkup says of a gate one has to hold open for another. */
export type SeveralFact =
  | {
      readonly kind: 'held-gate'
      /** It takes more than can play, or the plate is on another map, or too far off for one picture. */
      readonly why: 'short-of' | 'elsewhere' | 'too-far'
      readonly gateName: string
      readonly plateName: string
      readonly mapName: string
      readonly needs: number
      readonly players: number
      /** How many more are like that. */
      readonly others: number
    }
  /** Several get to the end of the game, one alone does not. */
  | { readonly kind: 'alone-no-end'; readonly name: string; readonly needs: number }

/**
 * The Checkup's rows about them. A gate nobody ever gets through is a problem.
 * The others are hints: two may play at two screens, where each goes through doors
 * alone, and a game may be meant for two only.
 */
export function severalFinding(found: ForSeveral, input: UsageOwnersInput): CheckupRow[] {
  const ownerOf = usageOwnerLookup(input)
  const gateRow = (why: Extract<SeveralFact, { kind: 'held-gate' }>['why'], gates: readonly GateAndPlate[]) => {
    const [first] = gates
    if (!first) return []
    const places = gates.map(({ gate }) => ownerOf(gate))
    const [{ ownerName: gateName, mapName, link }] = places
    const fact: SeveralFact = {
      ...{ kind: 'held-gate', why, gateName, plateName: ownerOf(first.plate).ownerName, mapName: mapName ?? '' },
      ...{ needs: first.needs, players: found.players, others: gates.length - 1 },
    }
    const isForTwoScreens = why === 'too-far' || (why === 'elsewhere' && found.players > 1)
    const severity = isForTwoScreens ? 'hint' : 'problem'
    return [{ id: `held-gate:${why}`, fact, severity, link, ...(places.length > 1 && { places }) } satisfies CheckupRow]
  }
  const alone = found.alone && ownerOf(found.alone.place)
  return [
    ...gateRow('short-of', found.shortOf),
    ...gateRow('elsewhere', found.elsewhere),
    ...gateRow('too-far', found.tooFar),
    ...(alone && found.alone
      ? [
          {
            id: 'alone-no-end',
            fact: { kind: 'alone-no-end', name: alone.ownerName, needs: found.alone.needs },
            severity: 'hint',
            link: alone.link,
          } satisfies CheckupRow,
        ]
      : []),
  ]
}
