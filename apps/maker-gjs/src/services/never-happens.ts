import { type ActionData, blockBodies, endBefore, routineEndsIn } from '@pixelrpg/engine'

import type { CheckupLink } from './game-checkup.model.ts'
import { ownLists } from './own-lists.ts'
import { type UsageOwnerRow, type UsageOwnersInput, usageOwnerLookup } from './usage-owner.model.ts'

/** Who has a list with a step that never happens, and where to change it. */
export interface NeverHappens {
  readonly owner: Pick<UsageOwnerRow, 'ownerKind' | 'ownerName'>
  readonly mapName?: string | null
  readonly link: CheckupLink | null
}

/**
 * Everybody whose list goes on behind a step that takes the hero away or ends
 * the game, each once. Not for "Stop here": that step says what it does, and
 * putting it in front of others is a way to keep them for later.
 */
export function neverHappens(input: UsageOwnersInput): NeverHappens[] {
  const routineEnds = routineEndsIn(input.project.routines ?? [])
  const isCutOff = (list: readonly ActionData[]): boolean =>
    list.some((action, index) => {
      const end = endBefore(list, index, routineEnds)
      return (end && end.type !== 'stop') || blockBodies(action).some(isCutOff)
    })
  const ownerOf = usageOwnerLookup(input)
  return [...ownLists(input)]
    .filter(({ lists }) => lists.some(isCutOff))
    .map(({ place }) => {
      const { ownerKind, ownerName, mapName, link } = ownerOf(place)
      return { owner: { ownerKind, ownerName }, mapName, link }
    })
}
