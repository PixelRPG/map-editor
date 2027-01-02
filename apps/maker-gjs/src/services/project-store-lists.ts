import {
  applyFlagRemove,
  applyFlagUpsert,
  applyItemRemove,
  applyItemUpsert,
  applyRoutineRemove,
  applyRoutineUpsert,
  applyTaskRemove,
  applyTaskUpsert,
  type FlagData,
  type FlagUsage,
  findFlagUsages,
  findItemUsages,
  findRoutineUsages,
  type GameProjectData,
  type ItemDefinition,
  type ItemUsage,
  type MapData,
  type RoutineDefinition,
  type RoutineUsage,
  type TaskData,
} from '@pixelrpg/engine'

import {
  broadcastFlagRemove,
  broadcastFlagUpsert,
  broadcastItemRemove,
  broadcastItemUpsert,
  broadcastRoutineRemove,
  broadcastRoutineUpsert,
  broadcastTaskRemove,
  broadcastTaskUpsert,
  type ProjectOpSender,
  startOf,
} from './project-store-broadcast.ts'
import type { ChangedRecord, Entry } from './step-records.ts'

/** A list of the project whose entries have an id, and each is an edit of its own for the others. */
interface KeptList<T> {
  readonly changed: 'flags-changed' | 'items-changed' | 'routines-changed' | 'tasks-changed'
  entries(data: GameProjectData): readonly T[] | undefined
  /** Into the project; `null` for what the file does not take. */
  put(data: GameProjectData, entry: T, from?: T): T | null
  remove(data: GameProjectData, id: string): boolean
  sendPut(out: ProjectOpSender | null, entry: T, before?: T): void
  sendRemove(out: ProjectOpSender | null, id: string): void
}

/** One whose entries the game names elsewhere: what is named stays. */
interface NamedList<T, U> extends KeptList<T> {
  usages(data: GameProjectData, maps: MapData[]): ReadonlyMap<string, U[]>
}

export const FLAGS: NamedList<FlagData, FlagUsage> = {
  changed: 'flags-changed',
  entries: (data) => data.flags,
  put: applyFlagUpsert,
  remove: applyFlagRemove,
  sendPut: broadcastFlagUpsert,
  sendRemove: broadcastFlagRemove,
  usages: findFlagUsages,
}

export const ITEMS: NamedList<ItemDefinition, ItemUsage> = {
  changed: 'items-changed',
  entries: (data) => data.items,
  put: applyItemUpsert,
  remove: applyItemRemove,
  sendPut: broadcastItemUpsert,
  sendRemove: broadcastItemRemove,
  usages: findItemUsages,
}

export const ROUTINES: NamedList<RoutineDefinition, RoutineUsage> = {
  changed: 'routines-changed',
  entries: (data) => data.routines,
  put: applyRoutineUpsert,
  remove: applyRoutineRemove,
  sendPut: broadcastRoutineUpsert,
  sendRemove: broadcastRoutineRemove,
  usages: findRoutineUsages,
}

export const TASKS: KeptList<TaskData> = {
  changed: 'tasks-changed',
  entries: (data) => data.tasks,
  put: applyTaskUpsert,
  remove: applyTaskRemove,
  sendPut: broadcastTaskUpsert,
  sendRemove: broadcastTaskRemove,
}

/** What the lists need of the store. */
export interface ListPorts {
  data(): GameProjectData | null
  maps(): MapData[]
  out(): ProjectOpSender | null
  save(): void
  say(changed: KeptList<never>['changed']): void
}

export type TakenOut<T, U> =
  | { removed: true; previous: T }
  | { removed: false; reason: 'unknown' }
  | { removed: false; reason: 'in-use'; usage: U[] }

/**
 * Create or replace an entry by its id: save it, send it, say it. Answers what
 * is stored now and what it replaced (the undo step: put `previous` back, or
 * take the entry out when it is `null`); `null` when nothing changed, because
 * the file does not take such an entry.
 */
export function putInList<T extends { id: string }>(
  store: ListPorts,
  list: KeptList<T>,
  entry: T,
  from?: T,
): { stored: T; previous: T | null } | null {
  const data = store.data()
  if (!data) return null
  const previous = entryOf(list, data, entry.id)
  const stored = list.put(data, entry, from)
  if (!stored) return null
  store.save()
  list.sendPut(store.out(), stored, startOf(previous, entry))
  store.say(list.changed)
  return { stored, previous: previous && { ...previous } }
}

/** Take an entry out: save it, send it, say it. Answers what it was, `null` if there was none. */
export function takeOutOfList<T extends { id: string }>(store: ListPorts, list: KeptList<T>, id: string): T | null {
  const data = store.data()
  const previous = data && entryOf(list, data, id)
  if (!previous) return null
  list.remove(data, id)
  store.save()
  list.sendRemove(store.out(), id)
  store.say(list.changed)
  return { ...previous }
}

const LISTS = { flags: FLAGS, items: ITEMS, routines: ROUTINES, tasks: TASKS }

/** Put the entry `after` into its list, or take it out where there is none. */
export function putRecord(
  store: ListPorts,
  { list, id, before, after }: Exclude<ChangedRecord, { list: 'entityLibrary' }>,
): void {
  const kept = LISTS[list] as KeptList<Entry>
  if (after) putInList<Entry>(store, kept, after, before ?? undefined)
  else takeOutOfList(store, kept, id)
}

/**
 * {@link takeOutOfList} for an entry that something may still name. Such a one
 * is REFUSED, because whatever names it would point at nothing, and the answer
 * says where it is used so that a person can be told.
 */
export function takeOutIfUnused<T extends { id: string }, U>(
  store: ListPorts,
  list: NamedList<T, U>,
  id: string,
): TakenOut<T, U> {
  const data = store.data()
  const isThere = data !== null && entryOf(list, data, id) !== null
  const usage = isThere ? (list.usages(data, store.maps()).get(id) ?? []) : []
  if (usage.length > 0) return { removed: false, reason: 'in-use', usage }
  const previous = takeOutOfList(store, list, id)
  return previous ? { removed: true, previous } : { removed: false, reason: 'unknown' }
}

function entryOf<T extends { id: string }>(list: KeptList<T>, data: GameProjectData, id: string): T | null {
  return list.entries(data)?.find((entry) => entry.id === id) ?? null
}
