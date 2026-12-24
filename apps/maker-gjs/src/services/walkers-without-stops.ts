import {
  effectiveComponentRegistry,
  type GameProjectData,
  type MapData,
  resolvePlacementDefinition,
  roundStops,
  walksRound,
} from '@pixelrpg/engine'

/** Somebody on a map who is meant to walk a round and has none to walk. */
export interface WalkerWithoutStops {
  readonly mapId: string
  readonly placementId: string
  readonly name: string
}

/**
 * Everybody who should walk a round and stands still, because nobody has drawn
 * it yet. Asked of the ones on the maps and not of the kinds: the stops are
 * drawn on a map. An enemy counts only while the project fights.
 */
export function walkersWithoutStops(
  project: Pick<GameProjectData, 'entityLibrary' | 'gameSystems'>,
  maps: Iterable<MapData>,
): WalkerWithoutStops[] {
  const registry = effectiveComponentRegistry(project)
  const library = project.entityLibrary ?? []
  return [...maps].flatMap(({ id: mapId, objectPlacements = [] }) =>
    objectPlacements.flatMap((placement) => {
      const definition = resolvePlacementDefinition(placement, library)
      const components = definition?.components.filter(({ type }) => type in registry) ?? []
      if (!definition || !walksRound(components) || roundStops(components).length > 0) return []
      return [{ mapId, placementId: placement.id, name: definition.name }]
    }),
  )
}
