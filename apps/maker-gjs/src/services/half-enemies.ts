import {
  type ComponentSpecRegistry,
  effectiveComponentRegistry,
  type EntityDefinition,
  type GameProjectData,
  type MapData,
  missingNeeds,
  resolvePlacementDefinition,
} from '@pixelrpg/engine'

import type { ProjectStore } from './project-store.ts'
import type { UndoOffer } from './undo-toasts.ts'

/**
 * Enemies nobody can beat: made by an app that gave "Enemy" alone, without
 * what a hit needs (`entity/abilities.ts`). The ones of the library are mended;
 * one that is an enemy on its map only is shown.
 */
export interface HalfEnemies {
  /** The names of those in the library. */
  readonly names: readonly string[]
  readonly placed: readonly { readonly mapId: string; readonly placementId: string; readonly name: string }[]
}

type Project = Pick<GameProjectData, 'entityLibrary' | 'gameSystems' | 'playerActorId'>

function isHalf({ components }: Pick<EntityDefinition, 'components'>, registry: ComponentSpecRegistry): boolean {
  // Without fighting nobody is an enemy, and the registry knows no such component.
  if (!registry.hostile || !components.some(({ type }) => type === 'hostile')) return false
  return missingNeeds(components, registry).length > 0
}

const inLibrary = (project: Project, registry: ComponentSpecRegistry): EntityDefinition[] =>
  (project.entityLibrary ?? []).filter((entity) => entity.id !== project.playerActorId && isHalf(entity, registry))

export function halfEnemies(project: Project, maps: Iterable<MapData>): HalfEnemies {
  const registry = effectiveComponentRegistry(project)
  const known = inLibrary(project, registry)
  const placed = [...maps].flatMap(({ id: mapId, objectPlacements = [] }) =>
    objectPlacements.flatMap((placement) => {
      const definition = resolvePlacementDefinition(placement, project.entityLibrary ?? [])
      if (!definition || known.some(({ id }) => id === placement.defId) || !isHalf(definition, registry)) return []
      return [{ mapId, placementId: placement.id, name: definition.name }]
    }),
  )
  return { names: known.map(({ name }) => name), placed }
}

/** Give those of the library what they lack. Answers the way back, or `null` when there was nothing to do. */
export function mendEnemies(store: Pick<ProjectStore, 'data' | 'upsertEntity'>): UndoOffer | null {
  const { data } = store
  if (!data) return null
  const registry = effectiveComponentRegistry(data)
  const changes = inLibrary(data, registry).map((before) => {
    const components = [...before.components, ...missingNeeds(before.components, registry)]
    return { before, after: { ...before, components } }
  })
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
