import { type GameProjectData, type MapData, type ObjectPlacement, unreadEntriesOf, unreadIdOf } from '@pixelrpg/engine'

/** So many of something on one map. */
export interface CountOnMap {
  readonly mapId: string
  readonly count: number
}

/** Those on one map whose entry of the Library is gone. */
export interface GoneOnMap {
  readonly map: MapData
  readonly placements: readonly ObjectPlacement[]
}

/**
 * The things on each map that name an entry of the Library that is gone: the
 * game and the editor both leave them out, so nobody sees that one is missing.
 * An entry this build cannot read is still there, and has a row of its own.
 */
export function goneOnMaps(project: GameProjectData, maps: readonly MapData[]): GoneOnMap[] {
  const unread = unreadEntriesOf(project).filter(({ list }) => list === 'entityLibrary')
  const known = new Set<unknown>([...(project.entityLibrary ?? []).map(({ id }) => id), ...unread.map(unreadIdOf)])
  return maps.flatMap((map) => {
    const placements = (map.objectPlacements ?? []).filter(({ defId, inline }) => !inline && defId && !known.has(defId))
    return placements.length > 0 ? [{ map, placements }] : []
  })
}

/** How many of {@link goneOnMaps} there are on each map. */
export const thingsGone = (project: GameProjectData, maps: readonly MapData[]): CountOnMap[] =>
  goneOnMaps(project, maps).map(({ map, placements }) => ({ mapId: map.id, count: placements.length }))
