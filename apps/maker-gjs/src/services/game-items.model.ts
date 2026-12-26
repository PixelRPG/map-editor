import {
  effectiveLanguages,
  findItemUsages,
  type GameProjectData,
  type ItemDefinition,
  type ItemKind,
  type ItemUsageVia,
  type LocalizedText,
  type MapData,
  resolveText,
} from '@pixelrpg/engine'

import { type UsageOwnerRow, usageOwnerLookup } from './usage-owner.model.ts'

/**
 * The Game page's Items section as facts: one row per item with every
 * place that names it. String-free like `game-flags.model.ts`;
 * `widgets/game/items-list.ts` owns the words.
 */

/** One place an item is used, with where a tap goes. */
export interface ItemUsageRow extends UsageOwnerRow {
  /** Unique within its item (a thing can name one item twice). */
  readonly key: string
  readonly via: ItemUsageVia
}

/** One item and its usages. */
export interface ItemRow {
  readonly id: string
  /** The name in the project's default language. */
  readonly name: string
  /** The name as the project keeps it, in every language. */
  readonly names: LocalizedText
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
  readonly project: Pick<GameProjectData, 'entityLibrary' | 'items' | 'routines' | 'tasks' | 'languages'>
  readonly maps: readonly MapData[]
  /** Ids of library entries that are characters: their tap opens the Cast. */
  readonly characterIds: readonly string[]
}

/** Every item in project order, each with the places that name it. */
export function buildItemRows(input: ItemsModelInput): ItemRow[] {
  const { project, maps } = input
  const locale = effectiveLanguages(project.languages).default
  const usages = findItemUsages(project, maps)
  const ownerOf = usageOwnerLookup(input)

  return (project.items ?? []).map((item) => ({
    id: item.id,
    name: resolveText(item.name, locale, locale),
    names: item.name,
    kind: item.kind,
    icon: item.icon,
    price: item.price ?? null,
    use: item.use,
    slot: item.slot,
    swing: item.swing,
    modifiers: item.modifiers,
    usages: (usages.get(item.id) ?? []).map((u, i) => {
      const owner = ownerOf(u)
      return {
        key: `${u.mapId ?? ''}/${u.placementId ?? `${u.owner.kind}:${u.owner.id}`}/${u.stateIndex ?? ''}/${u.actionIndex ?? ''}/${u.via}/${i}`,
        via: u.via,
        ...owner,
        // The item is a row of this very list: a tap would lead nowhere new.
        link: owner.ownerKind === 'item' ? null : owner.link,
      }
    }),
  }))
}
