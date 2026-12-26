import {
  effectiveComponentRegistry,
  type GameProjectData,
  type MapData,
  resolvePlacementDefinition,
  sightOf,
  startFlags,
} from '@pixelrpg/engine'

/** An enemy that notices the hero as the game begins. */
export interface EarlyEnemy {
  readonly mapId: string
  readonly placementId: string
  readonly name: string
}

/**
 * The enemies that see the hero on the very first tile of the game, before
 * somebody has found the keys. As far as `HostileAiSystem` sees: straight from
 * tile to tile, through walls as well.
 */
export function seenAtTheStart(
  project: Pick<GameProjectData, 'entityLibrary' | 'gameSystems' | 'startup'>,
  maps: Iterable<MapData>,
): EarlyEnemy[] {
  const library = project.entityLibrary ?? []
  const map = [...maps].find(({ id }) => id === project.startup?.initialMapId)
  const [start] = startFlags(map, library)
  if (!map || !start) return []
  const registry = effectiveComponentRegistry(project)
  return (map.objectPlacements ?? []).flatMap((placement) => {
    const thing = resolvePlacementDefinition(placement, library)
    const sight = thing ? sightOf(thing.components, registry) : 0
    const away = Math.hypot(placement.tileX - start.tileX, placement.tileY - start.tileY)
    return thing && sight > 0 && away <= sight ? [{ mapId: map.id, placementId: placement.id, name: thing.name }] : []
  })
}
