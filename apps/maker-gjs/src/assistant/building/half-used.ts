import { type FlagData, findFlagUsages } from '@pixelrpg/engine'

import { type GameFacts, ownersTold } from '../game-facts.ts'

/** What the game remembers and only half uses, a sentence for each: often a name was written in two ways. */
function halfUsed(facts: GameFacts): Map<string, string> {
  const [usages, told] = [findFlagUsages(facts.data, facts.maps), ownersTold(facts)]
  const words = ({ id, name }: FlagData): string | null => {
    const used = usages.get(id) ?? []
    const [asks, sets] = (['read', 'write'] as const).map((access) => used.filter((one) => one.access === access))
    if (asks.length > 0 && sets.length === 0) return `Nobody sets "${name}" yet, and ${told(asks)} asks for it.`
    if (sets.length > 0 && asks.length === 0) return `Nobody asks for "${name}" yet, and ${told(sets)} sets it.`
    return null
  }
  return new Map((facts.data.flags ?? []).flatMap((flag) => [[flag.id, words(flag)] as const]).filter(isTold))
}

const isTold = (entry: readonly [string, string | null]): entry is readonly [string, string] => entry[1] !== null

/** Of {@link halfUsed} what a call brought. What was so before is no news, whoever asks for it now. */
export function newlyHalfUsed(before: GameFacts, after: GameFacts): string[] {
  const side = (sentence?: string) => sentence?.split(' "')[0]
  const old = halfUsed(before)
  return [...halfUsed(after)].filter(([id, now]) => side(old.get(id)) !== side(now)).map(([, now]) => now)
}
