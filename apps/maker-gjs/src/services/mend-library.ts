import {
  type ComponentData,
  type ComponentSpecRegistry,
  effectiveComponentRegistry,
  type EntityDefinition,
  type GameProjectData,
  heroIds,
  type MapData,
  resolvePlacementDefinition,
  withMissing,
} from '@pixelrpg/engine'

import type { ProjectStore } from './project-store.ts'
import type { UndoOffer } from './undo-toasts.ts'

/** What a thing lacks to work, as the components to give it (instead of one of that type it has); empty for one that is whole. */
export type Lacks = (
  thing: Pick<EntityDefinition, 'components' | 'states'>,
  registry: ComponentSpecRegistry,
) => readonly ComponentData[]

/** Who lacks something: those of the library are mended, one that lacks it on its map only is shown. */
export interface Lacking {
  /** Those in the library. */
  readonly library: readonly Pick<EntityDefinition, 'id' | 'name' | 'editorData'>[]
  readonly placed: readonly { readonly mapId: string; readonly placementId: string; readonly name: string }[]
}

type Project = Pick<GameProjectData, 'entityLibrary' | 'gameSystems' | 'playerActorId' | 'moreHeroes'>

/** Give those of the library that `isMeant` what they lack. Answers the way back, or `null` when there was nothing to do. */
export function mendLibrary(
  store: Pick<ProjectStore, 'data' | 'upsertEntity'>,
  lacks: Lacks,
  isMeant: (entity: EntityDefinition) => boolean = () => true,
): UndoOffer | null {
  const { data } = store
  if (!data) return null
  const registry = effectiveComponentRegistry(data)
  const changes = lackingInLibrary(data, lacks, registry)
    .filter(isMeant)
    .map((before) => ({
      before,
      after: { ...before, components: withMissing(before.components, lacks(before, registry)) },
    }))
  if (changes.length === 0) return null
  for (const { after } of changes) store.upsertEntity(after, 'game')
  const now = (id: string) => data.entityLibrary?.find((entity) => entity.id === id)
  return {
    left: () => store.data === data && JSON.stringify(changes.map(({ before }) => now(before.id))),
    undo() {
      if (store.data !== data) return
      for (const { before, after } of changes) {
        // One that somebody changed meanwhile is theirs now.
        if (JSON.stringify(now(before.id)) === JSON.stringify(after)) store.upsertEntity(before, 'game', after)
      }
    },
  }
}

/** The things of the library that lack something, without those a player is. */
export function lackingInLibrary(
  project: Project,
  lacks: Lacks,
  registry = effectiveComponentRegistry(project),
): EntityDefinition[] {
  const heroes = heroIds(project)
  return (project.entityLibrary ?? []).filter((entity) => !heroes.has(entity.id) && lacks(entity, registry).length > 0)
}

/** Those that lack something on their map only: what `known` lacks anyway is left out. */
export function lackingOnMaps(
  project: Project,
  maps: Iterable<MapData>,
  lacks: Lacks,
  known: readonly EntityDefinition[],
): Lacking['placed'] {
  const registry = effectiveComponentRegistry(project)
  return [...maps].flatMap(({ id: mapId, objectPlacements = [] }) =>
    objectPlacements.flatMap((placement) => {
      const definition = resolvePlacementDefinition(placement, project.entityLibrary ?? [])
      if (!definition || known.some(({ id }) => id === placement.defId)) return []
      if (lacks(definition, registry).length === 0) return []
      return [{ mapId, placementId: placement.id, name: definition.name }]
    }),
  )
}
