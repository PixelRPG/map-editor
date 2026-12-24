import {
  definitionCanWalk,
  resolvePlacementDefinition,
  type MapData,
  applyEntityRemove,
  applyEntityUpsert,
  applyPlayerSet,
  ENTITY_REMOVE_KIND,
  effectiveGameSystems,
  effectiveLanguages,
  ENTITY_UPSERT_KIND,
  type EntityDefinition,
  type FlagKind,
  type GameProjectData,
  isEntityDefinition,
  type MapReference,
  PLAYER_SET_KIND,
  type ProjectLanguages,
  type ProjectOp,
  resolveText,
  type RoutineDefinition,
  routineEndsIn,
  routineMayAsk,
  routinesRunBy,
} from '@pixelrpg/engine'
import { spriteSetLabel, type SpriteSetNaming } from './enemy-figures.ts'

/**
 * Pure entity-library reads and the entity-library slice of the
 * inbound-op router behind `ProjectStore`. gi-free so they unit-test
 * under the node target; the store keeps persistence, broadcast and
 * event ordering.
 */

/** The game system that lets somebody come along with the hero. */
const FRIENDS = 'companion'

/** One choice in a component inspector's ref picker. */
export interface RefOption {
  value: string
  label: string
}

/** A flag as the pickers list it; `kind` picks the editor of its value. */
export type FlagOption = RefOption & { kind?: FlagKind }

/** A routine as the pickers list it, with what the "may it stand here" rules read. */
export type RoutineOption = RefOption & { mayAsk: boolean; runs: string[]; ends: boolean }

/** The entity definition with the given id, or `null`. */
export function findEntityById(entities: readonly EntityDefinition[], id: string): EntityDefinition | null {
  return entities.find((e) => e.id === id) ?? null
}

/** A thing on a map, as the pickers list it. A copied map keeps its ids, so an id can show up once per map. */
export type PlacementOption = RefOption & {
  mapId: string
  mapName: string
  tileX: number
  tileY: number
  /** Whether a move route can walk it; absent for a thing whose definition is gone. */
  walks?: boolean
}

/** Every thing placed on the loaded maps, by the name it goes by there (`''` for one without a name). */
export function placementChoices(maps: Iterable<MapData>, library: readonly EntityDefinition[]): PlacementOption[] {
  return [...maps].flatMap((map) =>
    (map.objectPlacements ?? []).map((placement) => {
      const definition = resolvePlacementDefinition(placement, library)
      return {
        value: placement.id,
        label: definition?.name.trim() ?? '',
        mapId: map.id,
        mapName: map.name?.trim() || map.id,
        tileX: placement.tileX,
        tileY: placement.tileY,
        ...(definition ? { walks: definitionCanWalk(definition) } : {}),
      }
    }),
  )
}

/**
 * Project ref-picker options for the component inspectors: every map by
 * id, and every loaded sprite set as a selectable appearance. Falls back
 * to the id as the label wherever a display name is missing.
 */
export function buildRefOptions(
  maps: readonly MapReference[] | undefined,
  spriteSets: ReadonlyMap<string, { data?: SpriteSetNaming }> | undefined,
  languages?: ProjectLanguages,
  flags?: readonly { id: string; name: string; kind?: FlagKind }[],
  items?: readonly RefOption[],
  routines: readonly RoutineDefinition[] = [],
  placements?: readonly PlacementOption[],
): {
  maps: RefOption[]
  appearances: RefOption[]
  languages?: ProjectLanguages
  flags: FlagOption[]
  items: RefOption[]
  routines: RoutineOption[]
  placements: PlacementOption[]
} {
  const routineEnds = routineEndsIn(routines)
  return {
    items: [...(items ?? [])],
    routines: routines.map((r) => ({
      value: r.id,
      label: r.name,
      mayAsk: routineMayAsk(routines, r.id),
      runs: routinesRunBy(routines, r.id),
      ends: routineEnds(r.id),
    })),
    placements: [...(placements ?? [])],
    ...(languages ? { languages } : {}),
    flags: (flags ?? []).map((f) => ({ value: f.id, label: f.name, ...(f.kind ? { kind: f.kind } : {}) })),
    maps: (maps ?? []).map((m) => ({ value: m.id, label: m.name ?? m.id })),
    appearances: spriteSets
      ? [...spriteSets.entries()].map(([id, set]) => ({ value: id, label: spriteSetLabel(id, set.data) }))
      : [],
  }
}

/** Said to the action lists only while it holds, so a project that uses friends has the options it always had. */
export function friendsOption(project: Pick<GameProjectData, 'gameSystems'> | undefined): { friendsOff?: true } {
  const isOn = !project || effectiveGameSystems(project).some(({ id }) => id === FRIENDS)
  return isOn ? {} : { friendsOff: true }
}

/**
 * Apply an inbound entity-library op (`entity.upsert`, `entity.remove`
 * or `player.set`) to `data`, reporting whether it matched. `false`
 * leaves `data` untouched and tells the caller to keep routing — the
 * remaining `__project/*` kinds need more than a `GameProjectData`.
 * Idempotent: the engine's `apply*` helpers replace-by-id.
 */
export function applyEntityLibraryOp(data: GameProjectData, op: ProjectOp): boolean {
  if (op.kind === ENTITY_UPSERT_KIND) {
    const { entity } = op.payload
    // What a newer version wrote is kept. One the file does not take is held back from it, and only that one.
    if (isEntityDefinition(entity)) applyEntityUpsert(data, entity)
    else console.warn('[ProjectStore] a peer sent a thing that is none, ignored')
  } else if (op.kind === ENTITY_REMOVE_KIND) {
    applyEntityRemove(data, op.payload.entityId)
  } else if (op.kind === PLAYER_SET_KIND) {
    applyPlayerSet(data, op.payload.playerActorId)
  } else {
    return false
  }
  return true
}

/** The picker's item list: each item by its name in the project's default language. */
export function itemChoices(data: Pick<GameProjectData, 'items' | 'languages'> | undefined): RefOption[] {
  const locale = effectiveLanguages(data?.languages).default
  return (data?.items ?? []).map((i) => ({ value: i.id, label: resolveText(i.name, locale, locale) }))
}
