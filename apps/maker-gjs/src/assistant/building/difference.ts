import {
  editedLike,
  type EntityDefinition,
  type FlagData,
  type GameProjectData,
  isInBounds,
  type ItemDefinition,
  type MapData,
  type MapReference,
  type ObjectPlacement,
  type RoutineDefinition,
  sameJsonValue,
  type TaskData,
} from '@pixelrpg/engine'

import { type PaintChange, paintedBetween } from '../../services/painted-between.ts'
import type { ProjectStore } from '../../services/project-store.ts'
import type { GameFacts } from '../game-facts.ts'
import { changeFloor, type FloorChange, floorBetween } from './grounds.ts'
import { type BridgeChange, changeBridges } from './bridges.ts'
import { type AreaChange, areasBetween, changeAreas } from './areas.ts'
import { type AirChange, airBetween, changeAir } from './map-air.ts'
import type { Sheets } from './map-canvas.ts'
import { type NameChange, namesBetween, rename } from './names-changed.ts'
import { paintMap } from './painted.ts'
import { changeMoves, type MoveChange } from './picture-moves.ts'
import { cut, makeRoom, sizeBetween, type SizeChange } from './sizes.ts'
import { type HeroChange, heroesBetween } from './who-plays.ts'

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
/** Hears of something that an undo would take back and that was changed again since. */
export type Later = (what: string) => void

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
  /** Absent in what an older app kept. */
  readonly sizes?: readonly SizeChange[]
  readonly names?: readonly NameChange[]
  readonly heroes?: readonly HeroChange[]
  readonly airs?: readonly AirChange[]
  readonly areas?: readonly AreaChange[]
  readonly floors?: readonly FloorChange[]
  readonly bridges?: readonly BridgeChange[]
  readonly moves?: readonly MoveChange[]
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

/** What was done to `before` to get `after`. The ground of new room comes from the `sheets`. */
export function differenceBetween(before: GameFacts, after: GameFacts, sheets: Sheets): Difference {
  const records = LIST_NAMES.flatMap((list) =>
    changes<{ id: string }>(before.data[list], after.data[list]).map((change) => ({ list, ...change }) as RecordChange),
  )
  const [had, has] = [before, after].map(wholeMaps)
  const maps = [...new Set([...had.keys(), ...has.keys()])]
    .filter((id) => !had.has(id) || !has.has(id))
    .map((id) => ({ id, before: had.get(id) ?? null, after: has.get(id) ?? null }))
  const kept = after.maps.flatMap((map) => {
    const was = had.get(map.id)?.data
    return was ? [{ map, airs: airBetween(was, map), ...sizeBetween(was, map, sheets) }] : []
  })
  const places = kept.flatMap(({ map, roomy }) =>
    changes(roomy.objectPlacements, map.objectPlacements)
      // What the cut takes is no change of its own.
      .filter((one) => one.after || isInBounds(map, one.before?.tileX ?? 0, one.before?.tileY ?? 0))
      .map((change) => ({ mapId: map.id, ...change })),
  )
  const painted = kept.flatMap(({ map, roomy }) => paintedBetween(roomy, map) ?? [])
  const sizes = kept.flatMap(({ size }) => size ?? [])
  const airs = kept.flatMap((one) => one.airs)
  const areas = kept.flatMap(({ map, roomy }) => areasBetween(roomy, map))
  const floors = kept.flatMap(({ map }) => floorBetween(had.get(map.id)?.data, map))
  const names = namesBetween(before, after)
  const heroes = heroesBetween(before.data, after.data)
  const systems = { before: before.data.gameSystems ?? {}, after: after.data.gameSystems ?? {} }
  const start = { before: startOf(before), after: startOf(after) }
  return {
    records,
    maps,
    places,
    painted,
    ...(sizes.length > 0 ? { sizes } : {}),
    ...(names.length > 0 ? { names } : {}),
    ...(heroes.length > 0 ? { heroes } : {}),
    ...(airs.length > 0 ? { airs } : {}),
    ...(areas.length > 0 ? { areas } : {}),
    ...(floors.length > 0 ? { floors } : {}),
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

export const isNothing = ({ systems, start, ...lists }: Difference): boolean =>
  !systems && !start && Object.values(lists).every((list) => list.length === 0)

/**
 * Does it to the game with the operations a click sends, so friends and undo know each of them.
 * A map that goes is among the deleted ones of the maker then. With `isUnmade` it
 * is not: the call that made it is taken back, and nobody deleted anything.
 */
export function changeGame(store: ProjectStore, difference: Difference, { isUnmade = false } = {}): void {
  const { records, maps, places, painted, systems, start } = difference
  const {
    sizes = [],
    names = [],
    heroes = [],
    airs = [],
    areas = [],
    floors = [],
    bridges = [],
    moves = [],
  } = difference
  // Now, for the doors go first.
  const ledTo = new Set(
    maps.filter(({ after }) => !after).flatMap(({ id }) => (store.maps.mapsLeadingTo(id).length > 0 ? id : [])),
  )
  // Before the things: a friend must know the system when they arrive.
  if (systems) store.setGameSystems(systems.after ?? {}, systems.before ?? undefined)
  for (const size of sizes) makeRoom(store, size)
  // Before the tiles, so that the first Undo in the maker is one that somebody sees.
  for (const change of floors) changeFloor(store, change)
  for (const change of areas) changeAreas(store, change)
  for (const change of bridges) changeBridges(store, change)
  for (const change of moves) changeMoves(store, change)
  for (const change of painted) paintMap(store, change)
  for (const { list, before, after } of records) if (after) handsOf(list).send(store, after, before ?? undefined)
  // Whoever is new is there by now, and whoever goes is nobody's figure any more.
  for (const { player, after } of heroes) {
    if (player === 1) store.setPlayerActor(after, 'objects')
    else store.setMoreHero(player, after, 'objects')
  }
  // After who and what stands on them, and before the doors that lead there.
  for (const { after } of maps) if (after) store.maps.putMap(after.reference, structuredClone(after.data))
  // Whoever goes to another map is taken off the first one before.
  for (const { mapId, id, before, after } of places.toSorted((a, b) => Number(!!a.after) - Number(!!b.after))) {
    if (!after) store.takeOffMap({ mapId, placement: before as ObjectPlacement })
    else if (before) store.changePlacement(mapId, id, (now) => editedLike(now, before, after))
    else store.putOnMaps([{ mapId, placement: after }])
  }
  // Whoever walks off a part that goes has done so by now.
  for (const size of sizes) cut(store, size)
  for (const change of names) rename(store, change)
  for (const change of airs) changeAir(store, change)
  // On a new map it begins once that is there, and off one that goes before it does.
  if (start?.after) store.maps.setStartMap(start.after)
  for (const { id, after } of maps) if (!after) store.maps.removeMap(id, { isUndo: isUnmade, wasLedTo: ledTo.has(id) })
  // What named them is gone by now, and nothing goes that is still named.
  for (const { list, id, after } of records.toReversed()) if (!after) handsOf(list).take(store, id)
}
