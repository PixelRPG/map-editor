import {
  BUILT_IN_GAME_SYSTEMS,
  type EntityDefinition,
  flagError,
  GameProjectFormat,
  type GameProjectData,
  itemError,
  type MapData,
  renamedThing,
  resolveText,
  routineError,
  takenBack,
  taskError,
} from '@pixelrpg/engine'

import type { Changed } from './built-step.ts'
import { type ChangedRecord, type Entry, entryNow, partingOf, withChanges } from './step-records.ts'

/**
 * How many entries of the Library and of the lists one call may change while the game is open. The window stands still
 * for that long: 0.09 to 0.17 s for 50 with 20 things on four maps, and 0.26 to 0.28 s for the Undo.
 */
export const MAX_ENTRIES = 50

/** Why a file of a game does not take such an entry, by its list; `null` for one it takes. */
export const ENTRY_ERRORS: Readonly<Record<ChangedRecord['list'], (entry: unknown) => string | null>> = {
  flags: flagError,
  items: itemError,
  tasks: taskError,
  routines: routineError,
  entityLibrary: (entry) => GameProjectFormat.entityError(entry),
}

/** The entries a call changes, and the parts of the game it is the first to need. */
export interface BuiltInProject {
  readonly records: readonly ChangedRecord[]
  /** The game systems that are switched on with it. They stay on when it is taken back: alone they do nothing. */
  readonly systems: readonly string[]
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** Reads what came over the bus; `null` for what is no change of entries. */
export function readEntries(records: unknown = [], systems: unknown = []): BuiltInProject | null {
  const isEntry = (value: unknown, id: unknown) => value === null || (isObject(value) && value.id === id)
  const isRecord = (one: unknown): one is ChangedRecord =>
    isObject(one) &&
    typeof one.list === 'string' &&
    Object.hasOwn(ENTRY_ERRORS, one.list) &&
    typeof one.id === 'string' &&
    isEntry(one.before, one.id) &&
    isEntry(one.after, one.id) &&
    one.before !== one.after
  const isSystem = (id: unknown): id is string => typeof id === 'string' && Object.hasOwn(BUILT_IN_GAME_SYSTEMS, id)
  const areRead = Array.isArray(records) && records.every(isRecord) && Array.isArray(systems) && systems.every(isSystem)
  return areRead ? { records, systems } : null
}

/** Whether the file of a game takes all of them, and there are not too many for one call. */
export const areEntriesFine = (records: readonly ChangedRecord[]): boolean =>
  records.length <= MAX_ENTRIES && records.every(({ list, after }) => !after || ENTRY_ERRORS[list](after) === null)

/**
 * The names of entries that are no longer as `records` found them: somebody changed the very same since, or needs in
 * another place what would go. `maps` are the maps as they are with the rest of the call.
 */
export function entriesChangedSince(
  records: readonly ChangedRecord[],
  data: GameProjectData,
  maps: MapData[],
  language: string,
): string[] {
  const clashing = records.flatMap((one) => {
    const now = entryNow(data, one)
    return one.after && !isAsFound(now, one) ? [now ?? one.after] : []
  })
  const leaving = records.filter(({ after }) => !after)
  const { stay } = partingOf(leaving, withChanges(data, records), maps)
  return [...clashing, ...stay.map(({ entry }) => entry)].map((entry) => entryName(entry, language))
}

function isAsFound(now: Entry | null, { before, after }: ChangedRecord): boolean {
  if (!now || !before) return now === before
  const since = sinceRenamed({ before, after }, now)
  let isSame = true
  takenBack<unknown>(now, since.before, since.after, () => {
    isSame = false
  })
  return isSame
}

/** `records` as they are to be done now: somebody may have been given another name since. */
export const recordsNow = (records: readonly ChangedRecord[], data: GameProjectData | null): ChangedRecord[] =>
  records.map((one) => {
    const now = entryNow(data, one)
    return now ? ({ ...one, ...sinceRenamed(one, now) } as ChangedRecord) : one
  })

/** With another name somebody speaks under that one, which is no other talk. */
export function sinceRenamed<T>({ before, after }: Changed<T>, now: T): Changed<T> {
  if (!isEntity(before) || !isEntity(after) || !isEntity(now)) return { before, after }
  if (before.name !== after.name || now.name === after.name) return { before, after }
  return {
    before: renamedThing(before, now.name) as unknown as T,
    after: renamedThing(after, now.name) as unknown as T,
  }
}

/** Whether `value` is somebody or something of the library. */
export const isEntity = (value: unknown): value is EntityDefinition =>
  isObject(value) && 'components' in value && 'name' in value

/** What people read of an entry. */
export const entryName = (entry: Entry, language: string): string =>
  resolveText('title' in entry ? entry.title : entry.name, language, language) || entry.id
