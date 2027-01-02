import {
  type EntityDefinition,
  findFlagUsages,
  findItemUsages,
  findRoutineUsages,
  type FlagData,
  type GameProjectData,
  type ItemDefinition,
  type MapData,
  type RoutineDefinition,
  sameJsonValue,
  takenBack,
  type TaskData,
} from '@pixelrpg/engine'

import { askersFor } from './people-asked-for.ts'
import { placesOf } from './placed-things.ts'
import { neededBy } from './things-steps-need.ts'

/** The lists of the project whose entries a step can change. */
export interface Records {
  readonly flags: FlagData
  readonly entityLibrary: EntityDefinition
  readonly items: ItemDefinition
  readonly routines: RoutineDefinition
  readonly tasks: TaskData
}

export type ListName = keyof Records

const LISTS = ['flags', 'entityLibrary', 'items', 'routines', 'tasks'] as const satisfies readonly ListName[]

/** An entry of the project as it was before a step and after it; `null` where it was not there. */
export type ChangedRecord = {
  [K in ListName]: {
    readonly list: K
    readonly id: string
    readonly before: Records[K] | null
    readonly after: Records[K] | null
  }
}[ListName]

export type Entry = Records[ListName]
export type Entries = { readonly [K in ListName]: readonly Records[K][] }

/**
 * An entry that came with a step and is still there when the step is undone: it is `used` in the rest of the game, it
 * was `changed` since, or another one that stays has `need` of it.
 */
export interface Stayed {
  readonly entry: Entry
  readonly why: 'used' | 'changed' | 'need'
}

/** The lists as they are now. An edit puts another entry into them and leaves the old one as it is. */
export const entriesOf = (data: GameProjectData | null): Entries => ({
  flags: [...(data?.flags ?? [])],
  entityLibrary: [...(data?.entityLibrary ?? [])],
  items: [...(data?.items ?? [])],
  routines: [...(data?.routines ?? [])],
  tasks: [...(data?.tasks ?? [])],
})

export function changedBetween(before: Entries, after: Entries): ChangedRecord[] {
  return LISTS.flatMap((list) => {
    const [was, is] = [before, after].map((all) => {
      const entries: readonly Entry[] = all[list]
      return new Map(entries.map((entry) => [entry.id, entry]))
    })
    return [...new Set([...was.keys(), ...is.keys()])].flatMap((id) => {
      const record = { list, id, before: was.get(id) ?? null, after: is.get(id) ?? null } as ChangedRecord
      return record.before === record.after ? [] : [record]
    })
  })
}

/** The entry of `record` as it is in the project now. */
export function entryNow(data: GameProjectData | null, { list, id }: ChangedRecord): Entry | null {
  const entries: readonly Entry[] = data?.[list] ?? []
  return entries.find((entry) => entry.id === id) ?? null
}

/** What makes undone what `record` did. */
export const turned = (record: ChangedRecord): ChangedRecord =>
  ({ ...record, before: record.after, after: record.before }) as ChangedRecord

const nameOf = (entry: Entry | null): unknown => (entry && 'name' in entry ? entry.name : undefined)

/** Whether it was there before and after, under another name. */
export const isRenamed = ({ before, after }: ChangedRecord): boolean =>
  before !== null && after !== null && !sameJsonValue(nameOf(before), nameOf(after))

/**
 * Those of `records` that only change what is there, or none of them when somebody gave one of them another name
 * since: everybody speaks under that one now.
 */
export function changesLeft(records: readonly ChangedRecord[], data: GameProjectData | null): readonly ChangedRecord[] {
  const isCalledElse = (one: ChangedRecord) => {
    const now = entryNow(data, one)
    return now !== null && isRenamed(one) && !sameJsonValue(nameOf(now), nameOf(one.before))
  }
  const changes = records.filter(({ before, after }) => before && after)
  return changes.some(isCalledElse) ? [] : changes
}

/**
 * Which of `records` can go out of the project, each with the entry as it should be there and nothing after it. One
 * that was changed since is somebody's work, and one that the rest of the game still names would be missing there.
 * Those that name only each other go together. `stayed` are maps that came with them and stay: whoever stands there is
 * needed there, which is no use in the rest of the game.
 */
export function partingOf(
  records: readonly ChangedRecord[],
  data: GameProjectData,
  maps: MapData[],
  stayed: ReadonlySet<string> = new Set(),
): { readonly go: readonly ChangedRecord[]; readonly stay: readonly Stayed[] } {
  const there = records.filter((one) => entryNow(data, one) !== null)
  const isUsed = usesIn(
    without(data, there),
    maps.filter(({ id }) => !stayed.has(id)),
  )
  const reasonOf = (one: ChangedRecord) =>
    !sameJsonValue(entryNow(data, one), one.before) ? 'changed' : isUsed(one) ? 'used' : null
  const reasons = new Map<ChangedRecord, Stayed['why']>()
  for (const one of there) {
    const why = reasonOf(one)
    if (why) reasons.set(one, why)
  }
  const going = () => there.filter((one) => !reasons.has(one))
  for (let more = going(); more.length > 0; ) {
    more = more.filter(usesIn(without(data, more), maps))
    for (const one of more) reasons.set(one, 'need')
    if (more.length > 0) more = going()
  }
  const stay = there.flatMap((one): Stayed[] => {
    const [entry, why] = [entryNow(data, one), reasons.get(one)]
    return entry && why ? [{ entry, why }] : []
  })
  return { go: going(), stay }
}

/** `data` with what `records` bring and change in it. What they take out is still there. */
export function withChanges(data: GameProjectData, records: readonly ChangedRecord[]): GameProjectData {
  const lists = LISTS.map((list) => {
    const own = new Map(records.flatMap((one) => (one.list === list && one.after ? [[one.id, one]] : [])))
    const there = (data[list] ?? []) as readonly Entry[]
    const changed = there.map((now) => {
      const { before, after } = own.get(now.id) ?? {}
      return before && after ? takenBack<Entry>(now, before, after) : now
    })
    const come = [...own.values()].flatMap(({ id, after }) =>
      after && !there.some((one) => one.id === id) ? after : [],
    )
    return [list, [...changed, ...come]]
  })
  return { ...data, ...Object.fromEntries(lists) }
}

function without(data: GameProjectData, records: readonly ChangedRecord[]): GameProjectData {
  const gone = (list: ListName) => new Set(records.flatMap((one) => (one.list === list ? one.id : [])))
  const rest = LISTS.map((list) => {
    const ids = gone(list)
    return [list, (data[list] as readonly Entry[] | undefined)?.filter(({ id }) => !ids.has(id))]
  })
  return { ...data, ...Object.fromEntries(rest) }
}

/** Answers whether anything in the project or on its maps names an entry. Nothing names a task. */
function usesIn(project: GameProjectData, maps: MapData[]): (record: ChangedRecord) => boolean {
  const named = { flags: findFlagUsages, items: findItemUsages, routines: findRoutineUsages }
  return ({ list, id }) => {
    if (list === 'tasks') return false
    if (list !== 'entityLibrary') return (named[list](project, maps).get(id) ?? []).length > 0
    const game = { project, maps, characterIds: [] }
    return (
      project.playerActorId === id ||
      project.moreHeroes?.includes(id) === true ||
      placesOf(id, maps).length + askersFor(game, id).length + neededBy(game, id).length > 0
    )
  }
}
