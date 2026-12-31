import { type GameProjectData, type MapData, unreadEntriesOf, unreadIdOf } from '@pixelrpg/engine'

/** So many of something on one map. */
export interface CountOnMap {
  readonly mapId: string
  readonly count: number
}

/**
 * How many things on each map name an entry of the Library that is gone: the
 * game and the editor both leave them out, so nobody sees that one is missing.
 * An entry this build cannot read is still there, and has a row of its own.
 */
export function thingsGone(project: GameProjectData, maps: readonly MapData[]): CountOnMap[] {
  const unread = unreadEntriesOf(project).filter(({ list }) => list === 'entityLibrary')
  const known = new Set<unknown>([...(project.entityLibrary ?? []).map(({ id }) => id), ...unread.map(unreadIdOf)])
  return maps.flatMap(({ id: mapId, objectPlacements = [] }) => {
    const count = objectPlacements.filter(({ defId, inline }) => !inline && defId && !known.has(defId)).length
    return count > 0 ? [{ mapId, count }] : []
  })
}
