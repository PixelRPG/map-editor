import {
  effectiveLanguages,
  findItemUsages,
  type GameProjectData,
  type ItemDefinition,
  type ItemKind,
  type ItemUsageVia,
  type MapData,
  resolveText,
} from '@pixelrpg/engine'

import type { CheckupLink } from './game-checkup.model.ts'

/**
 * The Game page's Items section as facts: one row per item with every
 * place that names it. String-free like `game-flags.model.ts`;
 * `widgets/game/items-list.ts` owns the words.
 */

/** One place an item is used, with where a tap goes. */
export interface ItemUsageRow {
  /** Unique within its item (a thing can name one item twice). */
  readonly key: string
  readonly via: ItemUsageVia
  /** The thing's name (a placement's own name wins over its definition's). */
  readonly thingName: string
  /** The map it stands on, or `null` for a library thing not placed here. */
  readonly mapName: string | null
  readonly link: CheckupLink | null
}

/** One item and its usages. */
export interface ItemRow {
  readonly id: string
  /** The name in the project's default language. */
  readonly name: string
  readonly kind: ItemKind
  readonly icon: ItemDefinition['icon']
  readonly price: number | null
  readonly use: ItemDefinition['use']
  readonly slot: ItemDefinition['slot']
  readonly swing: ItemDefinition['swing']
  readonly modifiers: ItemDefinition['modifiers']
  readonly usages: readonly ItemUsageRow[]
}

export interface ItemsModelInput {
  readonly project: Pick<GameProjectData, 'entityLibrary' | 'items' | 'languages'>
  readonly maps: readonly MapData[]
  /** Ids of library entries that are characters: their tap opens the Cast. */
  readonly characterIds: readonly string[]
}

/** Every item in project order, each with the places that name it. */
export function buildItemRows(input: ItemsModelInput): ItemRow[] {
  const { project, maps, characterIds } = input
  const locale = effectiveLanguages(project.languages).default
  const usages = findItemUsages(project, maps)
  const defs = new Map((project.entityLibrary ?? []).map((d) => [d.id, d]))
  const mapById = new Map(maps.map((m) => [m.id, m]))
  const characters = new Set(characterIds)

  return (project.items ?? []).map((item) => ({
    id: item.id,
    name: resolveText(item.name, locale, locale),
    kind: item.kind,
    icon: item.icon,
    price: item.price ?? null,
    use: item.use,
    slot: item.slot,
    swing: item.swing,
    modifiers: item.modifiers,
    usages: (usages.get(item.id) ?? []).map((u, i) => {
      const map = u.mapId ? mapById.get(u.mapId) : undefined
      const placement = map?.objectPlacements?.find((p) => p.id === u.placementId)
      const def = defs.get(u.entityId)
      const link: CheckupLink | null =
        u.mapId && u.placementId
          ? { action: 'win.focus-placement', target: [u.mapId, u.placementId] }
          : defs.has(u.entityId)
            ? { action: characters.has(u.entityId) ? 'win.open-character' : 'win.open-object', target: u.entityId }
            : null
      return {
        key: `${u.mapId ?? ''}/${u.placementId ?? u.entityId}/${u.stateIndex ?? ''}/${u.actionIndex ?? ''}/${u.via}/${i}`,
        via: u.via,
        thingName: placement?.overrides?.name?.trim() || def?.name || u.entityId,
        mapName: map ? map.name?.trim() || map.id : null,
        link,
      }
    }),
  }))
}
