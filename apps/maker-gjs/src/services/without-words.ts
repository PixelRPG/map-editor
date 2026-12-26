import {
  effectiveComponentRegistry,
  type GameProjectData,
  type MapData,
  needsWords,
  resolvePlacementDefinition,
} from '@pixelrpg/engine'

import type { Lacking } from './mend-library.ts'

/**
 * Who stands on a map, is made to say something and has no words yet: a person
 * or a sign from "New thing" that nobody wrote anything for. The game cannot
 * make up words, so it stays silent there and looks broken.
 */
export function withoutWords(
  project: Pick<GameProjectData, 'entityLibrary' | 'gameSystems'>,
  maps: Iterable<MapData>,
): Lacking['placed'] {
  if (!effectiveComponentRegistry(project).dialogue) return []
  return [...maps].flatMap(({ id: mapId, objectPlacements = [] }) =>
    objectPlacements.flatMap((placement) => {
      const thing = resolvePlacementDefinition(placement, project.entityLibrary ?? [])
      return thing && needsWords(thing) ? [{ mapId, placementId: placement.id, name: thing.name }] : []
    }),
  )
}
