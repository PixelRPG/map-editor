import { type GameProjectData, type MapData, missingNeeds } from '@pixelrpg/engine'

import { type Lacking, lackingInLibrary, lackingOnMaps, type Lacks, mendLibrary } from './mend-library.ts'
import type { ProjectStore } from './project-store.ts'
import type { UndoOffer } from './undo-toasts.ts'

/**
 * Enemies nobody can beat: made by an app that gave "Enemy" alone, without
 * what a hit needs (`entity/abilities.ts`). The ones of the library are mended;
 * one that is an enemy on its map only is shown.
 */
export type HalfEnemies = Lacking

// Without fighting nobody is an enemy, and the registry knows no such component.
const lacks: Lacks = ({ components }, registry) =>
  registry.hostile ? missingNeeds(components, registry, ['hostile']) : []

export function halfEnemies(
  project: Pick<GameProjectData, 'entityLibrary' | 'gameSystems' | 'playerActorId'>,
  maps: Iterable<MapData>,
): HalfEnemies {
  const known = lackingInLibrary(project, lacks)
  return { names: known.map(({ name }) => name), placed: lackingOnMaps(project, maps, lacks, known) }
}

/** Give those of the library what they lack. Answers the way back, or `null` when there was nothing to do. */
export const mendEnemies = (store: Pick<ProjectStore, 'data' | 'upsertEntity'>): UndoOffer | null =>
  mendLibrary(store, lacks)
