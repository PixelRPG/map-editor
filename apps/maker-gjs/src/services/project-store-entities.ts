import {
  resolvePlacementDefinition,
  type MapData,
  applyEntityRemove,
  applyEntityUpsert,
  applyPlayerSet,
  ENTITY_REMOVE_KIND,
  effectiveLanguages,
  ENTITY_UPSERT_KIND,
  type EntityDefinition,
  type FlagKind,
  type GameProjectData,
  type MapReference,
  PLAYER_SET_KIND,
  type ProjectLanguages,
  type ProjectOp,
  resolveText,
  type RoutineDefinition,
  routineMayAsk,
  routinesRunBy,
} from '@pixelrpg/engine'

/**
 * Pure entity-library reads and the entity-library slice of the
 * inbound-op router behind `ProjectStore`. gi-free so they unit-test
 * under the node target; the store keeps persistence, broadcast and
 * event ordering.
 */

/** One choice in a component inspector's ref picker. */
export interface RefOption {
  value: string
  label: string
}

/** A flag as the pickers list it; `kind` picks the editor of its value. */
export type FlagOption = RefOption & { kind?: FlagKind }

/** A routine as the pickers list it, with what the "may it stand here" rules read. */
export type RoutineOption = RefOption & { mayAsk: boolean; runs: string[] }

/** The entity definition with the given id, or `null`. */
export function findEntityById(entities: readonly EntityDefinition[], id: string): EntityDefinition | null {
  return entities.find((e) => e.id === id) ?? null
}

/**
 * Every thing placed on the loaded maps, by the name it goes by there. An
 * action list names a thing without its map, and a duplicated map keeps its
 * ids, so the first one wins.
 */
export function placementChoices(maps: Iterable<MapData>, library: readonly EntityDefinition[]): RefOption[] {
  const names = new Map<string, string>()
  for (const map of maps) {
    for (const placement of map.objectPlacements ?? []) {
      if (names.has(placement.id)) continue
      const name = resolvePlacementDefinition(placement, library)?.name.trim()
      names.set(placement.id, name || placement.id)
    }
  }
  return [...names].map(([value, label]) => ({ value, label }))
}

/**
 * Project ref-picker options for the component inspectors: every map by
 * id, and every loaded sprite set as a selectable appearance. Falls back
 * to the id as the label wherever a display name is missing.
 */
export function buildRefOptions(
  maps: readonly MapReference[] | undefined,
  spriteSets: ReadonlyMap<string, { data?: { name?: string } }> | undefined,
  languages?: ProjectLanguages,
  flags?: readonly { id: string; name: string; kind?: FlagKind }[],
  items?: readonly RefOption[],
  routines: readonly RoutineDefinition[] = [],
  placements?: readonly RefOption[],
): {
  maps: RefOption[]
  appearances: RefOption[]
  languages?: ProjectLanguages
  flags: FlagOption[]
  items: RefOption[]
  routines: RoutineOption[]
  placements: RefOption[]
} {
  return {
    items: [...(items ?? [])],
    routines: routines.map((r) => ({
      value: r.id,
      label: r.name,
      mayAsk: routineMayAsk(routines, r.id),
      runs: routinesRunBy(routines, r.id),
    })),
    placements: [...(placements ?? [])],
    ...(languages ? { languages } : {}),
    flags: (flags ?? []).map((f) => ({ value: f.id, label: f.name, ...(f.kind ? { kind: f.kind } : {}) })),
    maps: (maps ?? []).map((m) => ({ value: m.id, label: m.name ?? m.id })),
    appearances: spriteSets
      ? [...spriteSets.entries()].map(([id, set]) => ({ value: id, label: set.data?.name ?? id }))
      : [],
  }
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
    applyEntityUpsert(data, op.payload.entity)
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
