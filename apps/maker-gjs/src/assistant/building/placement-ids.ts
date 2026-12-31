import { type MapData, unreadMapEntriesOf } from '@pixelrpg/engine'

import { uniqueIdFrom } from '../../services/project-store-sprite-sets.ts'

/** The ids of all that stands on `maps`, also of what this app cannot read. */
export function placementIdsOn(maps: readonly MapData[]): Set<string> {
  const placed = maps.flatMap(({ objectPlacements = [] }) => objectPlacements)
  const unread = maps.flatMap(unreadMapEntriesOf).map(({ entry }) => entry as { id?: unknown } | null)
  const ids = [
    ...placed.map(({ id }) => id),
    ...placed.map(({ inline }) => inline?.id),
    ...unread.map((one) => one?.id),
  ]
  return new Set(ids.filter((id) => typeof id === 'string'))
}

/**
 * The id of something new on a map, made of what it is called: `p-old-chest`.
 * Whoever reads the file, a condition or a save sees who is meant. No two in the
 * game share one, for each keeps its id when it goes to another map.
 */
export const newPlacementId = (called: string, taken: ReadonlySet<string>, mark?: string): string =>
  uniqueIdFrom(`p-${called}`, taken, 'p', mark)
