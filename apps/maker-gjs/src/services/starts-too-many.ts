import { type GameProjectData, type MapData, startFlags } from '@pixelrpg/engine'

/** A map with more than one start for the hero, and one that does nothing. */
export interface StartTooMany {
  readonly mapId: string
  readonly placementId: string
}

/**
 * Maps with two starts or more. Placing a second one moves the first, but an older
 * game may have them, or two people place one at the same moment.
 */
export function startsTooMany(
  project: Pick<GameProjectData, 'entityLibrary'>,
  maps: Iterable<MapData>,
): StartTooMany[] {
  return [...maps].flatMap((map) => {
    const second = startFlags(map, project.entityLibrary ?? [])[1]
    return second ? [{ mapId: map.id, placementId: second.id }] : []
  })
}
