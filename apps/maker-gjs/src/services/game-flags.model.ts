import { type FlagAccess, type FlagData, type FlagKind, type MapData, findFlagUsages } from '@pixelrpg/engine'
import type { GameProjectData } from '@pixelrpg/engine'

import { type UsageOwnerRow, usageOwnerLookup } from './usage-owner.model.ts'

/**
 * The Game page's Flags section as facts: one row per flag with every
 * place that reads or writes it. String-free like `game-checkup.model.ts`;
 * `widgets/game/flags-list.ts` owns the words.
 */

/** One place a flag is used, with where a tap goes. */
export interface FlagUsageRow extends UsageOwnerRow {
  /** Unique within its flag (a flag can be used twice by one thing). */
  readonly key: string
  readonly access: FlagAccess
}

/** One flag and its usages. */
export interface FlagRow {
  readonly id: string
  readonly name: string
  readonly kind: FlagKind
  /** The project knows it; `false` for an id that is used and has no flag, so no name to change. */
  readonly isListed: boolean
  /** Each thing has its own of it, like "Door is open". Those come last. */
  readonly isOwn: boolean
  readonly usages: readonly FlagUsageRow[]
}

export interface FlagsModelInput {
  readonly project: Pick<GameProjectData, 'entityLibrary' | 'flags' | 'items' | 'routines' | 'tasks' | 'languages'>
  readonly maps: readonly MapData[]
  /** Ids of library entries that are characters: their tap opens the Cast. */
  readonly characterIds: readonly string[]
}

/** Every flag, named flags first by their order in the project; unnamed ids a project still uses follow. */
export function buildFlagRows(input: FlagsModelInput): FlagRow[] {
  const { project, maps } = input
  const usages = findFlagUsages(project, maps)
  const ownerOf = usageOwnerLookup(input)

  const rowFor = (flag: Pick<FlagData, 'id' | 'name' | 'kind'> & Partial<FlagData>, isListed: boolean): FlagRow => {
    const list = usages.get(flag.id) ?? []
    return {
      id: flag.id,
      name: flag.name,
      kind: flag.kind,
      isListed,
      isOwn: flag.scope === 'thing',
      usages: list.map((u, i) => ({
        key: `${u.mapId ?? ''}/${u.placementId ?? `${u.owner.kind}:${u.owner.id}`}/${u.stateIndex ?? ''}/${u.actionIndex ?? ''}/${u.access}/${i}`,
        access: u.access,
        ...ownerOf(u),
      })),
    }
  }

  const rows = (project.flags ?? []).map((flag) => rowFor(flag, true))
  const known = new Set(rows.map((r) => r.id))
  for (const id of usages.keys()) if (!known.has(id)) rows.push(rowFor({ id, name: id, kind: 'yes-no' }, false))
  return [...rows.filter(({ isOwn }) => !isOwn), ...rows.filter(({ isOwn }) => isOwn)]
}
