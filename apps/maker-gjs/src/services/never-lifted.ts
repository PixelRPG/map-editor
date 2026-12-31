import {
  canBeLifted,
  effectiveComponentRegistry,
  type GameProjectData,
  type MapData,
  resolvePlacementDefinition,
} from '@pixelrpg/engine'

import type { Lacking } from './mend-library.ts'

/**
 * What stands on a map, has "Can be carried" and is never lifted, for the button always does
 * something else there: a sign is read, a person talks.
 */
export function neverLifted(
  project: Pick<GameProjectData, 'entityLibrary' | 'gameSystems'>,
  maps: Iterable<MapData>,
): Lacking['placed'] {
  const registry = effectiveComponentRegistry(project)
  if (!registry.carriable) return []
  return [...maps].flatMap(({ id: mapId, objectPlacements = [] }) =>
    objectPlacements.flatMap((placement) => {
      const thing = resolvePlacementDefinition(placement, project.entityLibrary ?? [])
      if (!thing?.components.some(({ type }) => type === 'carriable')) return []
      // What a switched off part of the game adds does nothing, so it is not in the way.
      const isOn = ({ type }: { readonly type: string }) => type in registry
      const states = thing.states?.map((state) => ({ ...state, components: state.components.filter(isOn) }))
      const isLifted = canBeLifted({ components: thing.components.filter(isOn), states })
      return isLifted ? [] : [{ mapId, placementId: placement.id, name: thing.name }]
    }),
  )
}
