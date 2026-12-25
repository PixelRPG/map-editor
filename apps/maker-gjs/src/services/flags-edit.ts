import {
  type FlagData,
  type FlagKind,
  type FlagScope,
  type FlagUsage,
  defaultFlagInitial,
  findFlagUsages,
  newFlagId,
} from '@pixelrpg/engine'

/**
 * Editing the project's flags — pure, so the picker and the store stay
 * thin and the rules can be specced headlessly.
 */

/** What a successful flag edit hands back: the entry it replaced, i.e. the undo step. */
export interface FlagEditResult {
  /** The flag as stored now. */
  flag: FlagData
  /** The flag before, or `null` when it was created (undo = remove it). */
  previous: FlagData | null
}

/** Why a removal was refused, or what to put back to undo it. */
export type FlagRemoveResult =
  | { removed: true; previous: FlagData }
  | { removed: false; reason: 'unknown' }
  | { removed: false; reason: 'in-use'; usage: FlagUsage[] }

/**
 * A flag called `name` with the kind's default start value and a free id.
 * `scope` says whose memory it is: one value for the game, or one per
 * placed thing — see `docs/concepts/save-record.md`.
 */
export function newFlag(
  list: readonly FlagData[],
  name: string,
  kind: FlagKind = 'yes-no',
  scope: FlagScope = 'game',
  mark?: string,
): FlagData {
  return { id: newFlagId(list, name, mark), name: name.trim(), kind, initial: defaultFlagInitial(kind), scope }
}

/** Where `flagId` is referenced, across the library and every loaded map. */
export function flagUsage(
  data: Parameters<typeof findFlagUsages>[0],
  maps: Parameters<typeof findFlagUsages>[1],
  flagId: string,
): FlagUsage[] {
  return findFlagUsages(data, maps).get(flagId) ?? []
}

/** The slice of the `ProjectStore` flags are edited through. */
export interface FlagStore {
  flags(): readonly FlagData[]
  upsertFlag(flag: FlagData, from?: FlagData): unknown
}

/**
 * Give a flag another name. Everything that sets or reads it goes by its id, so
 * nothing else changes. Two flags of one name would read as one: `'taken'`.
 */
export function renameFlag(store: FlagStore, flagId: string, typed: string): 'renamed' | 'taken' | 'unchanged' {
  const name = typed.trim()
  const flag = store.flags().find(({ id }) => id === flagId)
  if (!flag || !name || flag.name === name) return 'unchanged'
  const isTaken = store.flags().some((other) => other !== flag && other.name.toLowerCase() === name.toLowerCase())
  if (isTaken) return 'taken'
  store.upsertFlag({ ...flag, name }, flag)
  return 'renamed'
}
