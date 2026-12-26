import {
  effectiveComponentRegistry,
  type GameProjectData,
  type MapData,
  needsWords,
  resolvePlacementDefinition,
  saysNothing,
} from '@pixelrpg/engine'

import { firstStep, type LinkRow, listsIn } from './link-row.ts'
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

/** Somebody on a map with a line among what they say or do that is still empty. */
export type EmptyLine = Lacking['placed'][number] & { readonly row: LinkRow }

/**
 * Who has such a line, and where the first of them is: "Say something else
 * when…" begins with one. Who says nothing at all is one of {@link withoutWords}.
 */
export function emptyLines(
  project: Pick<GameProjectData, 'entityLibrary' | 'gameSystems'>,
  maps: Iterable<MapData>,
): EmptyLine[] {
  return [...maps].flatMap(({ id: mapId, objectPlacements = [] }) =>
    objectPlacements.flatMap((placement) => {
      const thing = resolvePlacementDefinition(placement, project.entityLibrary ?? [])
      const place = thing && firstStep(listsIn(thing), saysNothing)
      return place ? [{ mapId, placementId: placement.id, name: thing.name, row: { kind: 'step', place } }] : []
    }),
  )
}
