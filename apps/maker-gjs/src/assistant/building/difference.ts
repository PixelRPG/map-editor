import {
  editedLike,
  type EntityDefinition,
  type FlagData,
  type GameProjectData,
  type ItemDefinition,
  type MapData,
  type MapReference,
  type ObjectPlacement,
  type RoutineDefinition,
  sameJsonValue,
  type TaskData,
} from '@pixelrpg/engine'

import type { ProjectStore } from '../../services/project-store.ts'
import type { GameFacts } from '../game-facts.ts'
import { type PaintChange, paintMap, paintedBetween } from './painted.ts'

/** The lists of the project a call can change. What another names comes before it. */
interface Lists {
  flags: FlagData
  items: ItemDefinition
  tasks: TaskData
  entityLibrary: EntityDefinition
  routines: RoutineDefinition
}
export type ListName = keyof Lists

/** One entry as it was and as it is; `null` where there was or is none. */
export interface Changed<T> {
  readonly before: T | null
  readonly after: T | null
}
export type RecordChange = { [K in ListName]: Changed<Lists[K]> & { readonly list: K; readonly id: string } }[ListName]
export type PlaceChange = Changed<ObjectPlacement> & { readonly mapId: string; readonly id: string }

/** A map as a whole: how the game lists it, and all that is on it. */
export interface WholeMap {
  readonly reference: MapReference
  readonly data: MapData
}
export type MapChange = Changed<WholeMap> & { readonly id: string }

/** All that one call does to a game: what is sent to a friend, and what is kept to take it back. */
export interface Difference {
  readonly records: readonly RecordChange[]
  /** The maps that came or went, with everything on them. What is on the others is in {@link places} and {@link painted}. */
  readonly maps: readonly MapChange[]
  readonly places: readonly PlaceChange[]
  readonly painted: readonly PaintChange[]
  readonly systems?: Changed<NonNullable<GameProjectData['gameSystems']>>
  /** The map the game begins on, by its id. */
  readonly start?: Changed<string>
}

/** How an entry comes into a list of the game and goes out of it. */
interface Hands<T> {
  send(store: ProjectStore, after: T, before?: T): unknown
  take(store: ProjectStore, id: string): unknown
}

const LISTS: { readonly [K in ListName]: Hands<Lists[K]> } = {
  flags: {
    send: (store, after, before) => store.upsertFlag(after, before),
    take: (store, id) => store.removeFlag(id).removed,
  },
  items: {
    send: (store, after, before) => store.upsertItem(after, before),
    take: (store, id) => store.removeItem(id).removed,
  },
  tasks: {
    send: (store, after, before) => store.upsertTask(after, before),
    take: (store, id) => store.removeTask(id),
  },
  entityLibrary: {
    send: (store, after, before) => store.upsertEntity(after, 'objects', before),
    take: (store, id) => store.removeEntity(id, 'objects'),
  },
  routines: {
    send: (store, after, before) => store.upsertRoutine(after, before),
    take: (store, id) => store.removeRoutine(id).removed,
  },
}
const LIST_NAMES = Object.keys(LISTS) as ListName[]
/** For what is the same in every list; that an entry fits its list is held by {@link RecordChange}. */
const handsOf = (list: ListName) => LISTS[list] as unknown as Hands<{ id: string }>

/** What was done to `before` to get `after`. */
export function differenceBetween(before: GameFacts, after: GameFacts): Difference {
  const records = LIST_NAMES.flatMap((list) =>
    changes<{ id: string }>(before.data[list], after.data[list]).map((change) => ({ list, ...change }) as RecordChange),
  )
  const [had, has] = [before, after].map(wholeMaps)
  const maps = [...new Set([...had.keys(), ...has.keys()])]
    .filter((id) => !had.has(id) || !has.has(id))
    .map((id) => ({ id, before: had.get(id) ?? null, after: has.get(id) ?? null }))
  const places = after.maps
    .filter(({ id }) => had.has(id))
    .flatMap(({ id: mapId, objectPlacements }) =>
      changes(had.get(mapId)?.data.objectPlacements, objectPlacements).map((change) => ({ mapId, ...change })),
    )
  const painted = after.maps.flatMap((map) => {
    const was = had.get(map.id)?.data
    return (was && paintedBetween(was, map)) ?? []
  })
  const systems = { before: before.data.gameSystems ?? {}, after: after.data.gameSystems ?? {} }
  const start = { before: startOf(before), after: startOf(after) }
  return {
    records,
    maps,
    places,
    painted,
    ...(sameJsonValue(systems.before, systems.after) ? {} : { systems }),
    ...(start.before === start.after ? {} : { start }),
  }
}

const startOf = ({ data }: GameFacts): string | null => data.startup?.initialMapId ?? null

const wholeMaps = ({ data, maps }: GameFacts): Map<string, WholeMap> =>
  new Map(
    maps.flatMap((map) => {
      const reference = data.maps.find(({ id }) => id === map.id)
      return reference ? [[map.id, { reference, data: map }]] : []
    }),
  )

function changes<T extends { id: string }>(before: readonly T[] = [], after: readonly T[] = []) {
  const [was, is] = [before, after].map((list) => new Map(list.map((one) => [one.id, one])))
  return [...new Set([...was.keys(), ...is.keys()])]
    .map((id) => ({ id, before: was.get(id) ?? null, after: is.get(id) ?? null }))
    .filter((change) => !sameJsonValue(change.before, change.after))
}

export const isNothing = ({ records, maps, places, painted, systems, start }: Difference): boolean =>
  records.length === 0 && maps.length === 0 && places.length === 0 && painted.length === 0 && !systems && !start

/** Does it to the game with the operations a click sends, so friends and undo know each of them. */
export function changeGame(store: ProjectStore, { records, maps, places, painted, systems, start }: Difference): void {
  // Before the things: a friend must know the system when they arrive.
  if (systems) store.setGameSystems(systems.after ?? {}, systems.before ?? undefined)
  for (const change of painted) paintMap(store, change)
  for (const { list, before, after } of records) if (after) handsOf(list).send(store, after, before ?? undefined)
  // After who and what stands on them, and before the doors that lead there.
  for (const { after } of maps) if (after) store.putMap(after.reference, structuredClone(after.data))
  // Whoever goes to another map is taken off the first one before.
  for (const { mapId, id, before, after } of places.toSorted((a, b) => Number(!!a.after) - Number(!!b.after))) {
    if (!after) store.takeOffMap({ mapId, placement: before as ObjectPlacement })
    else if (before) store.changePlacement(mapId, id, (now) => editedLike(now, before, after))
    else store.putOnMaps([{ mapId, placement: after }])
  }
  // On a new map it begins once that is there, and off one that goes before it does.
  if (start?.after) store.setStartMap(start.after)
  for (const { id, after } of maps) if (!after) store.removeMap(id, { isUndo: true })
  // What named them is gone by now, and nothing goes that is still named.
  for (const { list, id, after } of records.toReversed()) if (!after) handsOf(list).take(store, id)
}
