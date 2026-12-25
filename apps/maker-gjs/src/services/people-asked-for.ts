import { findPersonUsages, type GameProjectData, peopleOf, type PersonUsage } from '@pixelrpg/engine'

import { type UsageOwnerRow, type UsageOwnersInput, usageOwnerLookup } from './usage-owner.model.ts'

/**
 * Everything whose conditions ask about the person `entityId`, each once. What
 * they ask about themself goes with them, so it is left out.
 */
export function askersFor(input: UsageOwnersInput, entityId: string): UsageOwnerRow[] {
  return ownersOf(
    input,
    (usage) => usage.entityId === entityId && !(usage.owner.kind === 'thing' && usage.owner.id === entityId),
  )
}

/**
 * Lists and states that ask about somebody who is gone. A task has a row of
 * its own (`lostTaskRefs`), and nobody picked yet is `unfinishedThings`.
 */
export function askForNobody(input: UsageOwnersInput): UsageOwnerRow[] {
  const people = peopleOf(input.project, input.maps)
  return ownersOf(input, ({ entityId, owner }) => entityId !== '' && owner.kind !== 'task' && !people.has(entityId))
}

/** The ids conditions ask about, there or not. */
export function idsAskedFor(project: GameProjectData, maps: UsageOwnersInput['maps']): string[] {
  return findPersonUsages(project, maps).flatMap(({ entityId }) => entityId || [])
}

function ownersOf(input: UsageOwnersInput, isMeant: (usage: PersonUsage) => boolean): UsageOwnerRow[] {
  const usages = new Map(
    findPersonUsages(input.project, input.maps)
      .filter(isMeant)
      .map((usage) => [JSON.stringify([usage.owner, usage.mapId, usage.placementId]), usage]),
  )
  return [...usages.values()].map(usageOwnerLookup(input))
}
