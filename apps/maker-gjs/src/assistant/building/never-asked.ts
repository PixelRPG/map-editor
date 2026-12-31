import { type FlagData, findFlagUsages } from '@pixelrpg/engine'

import { type GameFacts, ownersTold } from '../game-facts.ts'

/** What some step remembers and nobody asks for, a sentence for each: often a name was written in two ways. */
function neverAsked(facts: GameFacts): Map<string, string> {
  const [usages, told] = [findFlagUsages(facts.data, facts.maps), ownersTold(facts)]
  const words = ({ id, name }: FlagData): [string, string][] => {
    const used = usages.get(id) ?? []
    return used.length > 0 && used.every(({ access }) => access === 'write')
      ? [[id, `Nobody asks for "${name}" yet, and ${told(used)} sets it.`]]
      : []
  }
  return new Map((facts.data.flags ?? []).flatMap(words))
}

/**
 * Of {@link neverAsked} what a call brought. What was so before is no news, whoever sets it now.
 * The other way round, asked for and never set, is a row of the Checkup.
 */
export function newlyNeverAsked(before: GameFacts, after: GameFacts): string[] {
  const old = neverAsked(before)
  return [...neverAsked(after)].filter(([id]) => !old.has(id)).map(([, sentence]) => sentence)
}
