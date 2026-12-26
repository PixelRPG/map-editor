import {
  type EntityDefinition,
  effectiveComponentRegistry,
  type GameProjectData,
  type MapData,
  missingTrigger,
  resolvePlacementDefinition,
} from '@pixelrpg/engine'

import { type Lacking, lackingInLibrary, lackingOnMaps, type Lacks, mendLibrary } from './mend-library.ts'
import type { ProjectStore } from './project-store.ts'
import type { UndoOffer } from './undo-toasts.ts'

type Project = Pick<GameProjectData, 'entityLibrary' | 'gameSystems' | 'playerActorId'>

const lacks: Lacks = (thing, registry) => {
  const trigger = missingTrigger(thing, registry)
  return trigger ? [trigger] : []
}

/**
 * Things with words or actions that nothing in the game ever starts. Only a
 * trigger of its own starts what a thing has: routines and items hold lists of
 * their own. One that gets its trigger wherever it stands on a map is fine.
 */
export function silentThings(project: Project, maps: readonly MapData[]): Lacking {
  const lacking = lackingInLibrary(project, lacks)
  const names = lacking.filter(isSilentSomewhere(project, maps)).map(({ name }) => name)
  return { names, placed: lackingOnMaps(project, maps, lacks, lacking) }
}

/** Let the hero start those of the library. Answers the way back, or `null` when there was nothing to do. */
export function mendSilent(
  store: Pick<ProjectStore, 'data' | 'upsertEntity'>,
  maps: readonly MapData[],
): UndoOffer | null {
  return store.data ? mendLibrary(store, lacks, isSilentSomewhere(store.data, maps)) : null
}

function isSilentSomewhere(project: Project, maps: readonly MapData[]): (entity: EntityDefinition) => boolean {
  const registry = effectiveComponentRegistry(project)
  const library = project.entityLibrary ?? []
  return ({ id }) => {
    const places = maps.flatMap(({ objectPlacements = [] }) => objectPlacements.filter(({ defId }) => defId === id))
    if (places.length === 0) return true
    return places.some((placement) => {
      const thing = resolvePlacementDefinition(placement, library)
      return thing !== null && thing !== undefined && lacks(thing, registry).length > 0
    })
  }
}
