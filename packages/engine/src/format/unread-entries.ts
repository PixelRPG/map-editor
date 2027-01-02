import { isOfNewerMaker, validateEntityDefinition } from '../entity/validate.ts'
import {
  creditEntryError,
  flagError,
  isEntityDefinition,
  itemError,
  routineError,
  soundEntryError,
  taskError,
} from '../types/data/index.ts'
import type { GameProjectData } from '../types/index.ts'

/** The lists of a project in which one bad entry says nothing about the others. */
const CHECKS = {
  entityLibrary: (entry: unknown) => {
    if (!isEntityDefinition(entry)) return 'not an entity definition'
    return isOfNewerMaker(entry) ? null : (validateEntityDefinition(entry)[0] ?? null)
  },
  credits: creditEntryError,
  sounds: soundEntryError,
  flags: flagError,
  items: itemError,
  routines: routineError,
  tasks: taskError,
} as const satisfies Partial<Record<keyof GameProjectData, (entry: never) => string | null>>

type ListName = keyof typeof CHECKS

/** An entry of the project file that this build cannot read. */
export interface UnreadEntry {
  readonly list: ListName
  /** Where it stood in its list. */
  readonly index: number
  readonly entry: unknown
  readonly error: string
}

/** Under a symbol: a copy of the project for a run, for a peer or for a comparison does not have them. */
const UNREAD = Symbol('unread entries')

type Holder = { [UNREAD]?: readonly UnreadEntry[] }

/** What {@link setUnreadAside} took out of `data`. */
export function unreadEntriesOf(data: GameProjectData | null | undefined): readonly UnreadEntry[] {
  return (data as Holder | null | undefined)?.[UNREAD] ?? []
}

/** The id an unread entry has, if it has one. */
export function unreadIdOf({ entry }: Pick<UnreadEntry, 'entry'>): string | null {
  const id = (entry as { id?: unknown } | null)?.id
  return typeof id === 'string' ? id : null
}

/** What to call an unread entry: its name, else its id, else `''`. */
export function unreadNameOf(unread: Pick<UnreadEntry, 'entry'>): string {
  const { name, title } = (unread.entry ?? {}) as { name?: unknown; title?: unknown }
  const own = [name, title].find((text) => typeof text === 'string' && text.trim() !== '')
  return (own as string | undefined) ?? unreadIdOf(unread) ?? ''
}

/**
 * Take the entries this build cannot read out of `data`, in place, so that the
 * rest of the game opens. They stay with it: {@link withUnreadEntries} puts
 * them back where they were when the project is written.
 */
export function setUnreadAside(data: GameProjectData): void {
  const unread: UnreadEntry[] = []
  for (const list of Object.keys(CHECKS) as ListName[]) {
    const entries: unknown = data[list]
    if (!Array.isArray(entries)) continue
    const seen = new Set<string>()
    const read = entries.filter((entry: unknown, index) => {
      const error = errorOf(list, entry, seen)
      if (error !== null) unread.push({ list, index, entry, error })
      return error === null
    })
    if (read.length < entries.length) Object.assign(data, { [list]: read })
  }
  if (unread.length > 0) (data as Holder)[UNREAD] = unread
}

/**
 * A map that names an unread flag or item makes the project declare it anew.
 * Take that stand-in out again: the real one is still in the file.
 */
export function dropStandIns(data: GameProjectData): void {
  const unread = unreadEntriesOf(data)
  const isUnread = (name: ListName, id: string) => unread.some((one) => one.list === name && unreadIdOf(one) === id)
  if (data.flags?.some(({ id }) => isUnread('flags', id))) {
    data.flags = data.flags.filter(({ id }) => !isUnread('flags', id))
  }
  if (data.items?.some(({ id }) => isUnread('items', id))) {
    data.items = data.items.filter(({ id }) => !isUnread('items', id))
  }
}

function errorOf(list: ListName, entry: unknown, seen: Set<string>): string | null {
  let error: string | null
  try {
    error = (CHECKS[list] as (entry: unknown) => string | null)(entry)
  } catch (cause) {
    error = `cannot be checked: ${String(cause)}`
  }
  if (error !== null) return error
  const { id } = entry as { id: string }
  if (seen.has(id)) return `duplicate id "${id}"`
  seen.add(id)
  return null
}

/** `data` as it is written: with every entry that was put aside, back in its place. */
export function withUnreadEntries(data: GameProjectData): GameProjectData {
  const unread = unreadEntriesOf(data)
  if (unread.length === 0) return data
  const lists: Partial<Record<ListName, unknown[]>> = {}
  // In the order of the file, so each finds the ones before it in their place.
  for (const { list, index, entry } of unread) {
    const entries = lists[list] ?? [...((data[list] as unknown[] | undefined) ?? [])]
    entries.splice(index, 0, entry)
    lists[list] = entries
  }
  return { ...data, ...lists } as GameProjectData
}
