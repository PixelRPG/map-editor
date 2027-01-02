import {
  assertMapPaths,
  type GameProjectData,
  GameProjectFormat,
  type GameProjectResource,
  isInBounds,
  isLocalizedText,
  isPlainFilename,
  type MapData,
  MapFormat,
  type MapReference,
  MAX_MAP_SIDE,
  resolveText,
  sameJsonValue,
} from '@pixelrpg/engine'

import type { Changed } from './built-step.ts'
import { mapsLeadingTo } from './project-store-maps.ts'
import { isSameRoom } from './room-behind.ts'
import type { Stayed } from './step-records.ts'

/**
 * How many maps one call may bring or take while the game is open, and how many tiles all of them together have: the
 * largest map there can be (512 x 512), or ten of 170 x 170. The window stands still for that long: 0.8 to 1.4 s for
 * either, and 1 to 1.8 s for the Undo, measured while the computer had much else to do. A map of 128 x 128 takes 0.1 s.
 */
export const MAX_NEW_MAPS = 10
export const MAX_NEW_TILES = 300_000

export const tilesOn = (changes: readonly MapChange[]): number =>
  changes.reduce((sum, { before, after }) => {
    const layers = (after ?? before)?.data.layers ?? []
    return layers.reduce((count, { sprites = [] }) => count + sprites.length, sum)
  }, 0)

/** A map as a whole: how the game lists it, and all that is on it. */
export interface WholeMap {
  readonly reference: MapReference
  readonly data: MapData
  /** The ids of the maps behind it in the list, where its place there is known. */
  readonly followedBy?: readonly string[]
}

/** A map that comes or goes. */
export type MapChange = Changed<WholeMap> & { readonly id: string }

export const mapTurned = ({ id, before, after }: MapChange): MapChange => ({ id, before: after, after: before })

/** A map that came with a step and is still there when the step is undone, as {@link Stayed}. */
export interface StayedMap {
  readonly entry: MapReference
  readonly why: Stayed['why']
}

/**
 * Which of the maps that were `made` by one step can go with it. One that somebody worked on is theirs, and one where
 * the game begins, or where something that stays leads to, would be missing. Those that lead only to each other go
 * together. `maps` are all there are, without the doors that go.
 */
export function mapsParting(
  made: readonly WholeMap[],
  data: GameProjectData,
  maps: readonly MapData[],
): { readonly go: readonly string[]; readonly stay: readonly StayedMap[] } {
  const beginsOn = data.startup?.initialMapId ?? data.maps[0]?.id
  const there = made.flatMap((one) => {
    const now = maps.find(({ id }) => id === one.data.id)
    const entry = data.maps.find(({ id }) => id === one.data.id)
    return now && entry ? [{ id: now.id, made: one, now, entry }] : []
  })
  const reasons = new Map<string, Stayed['why']>()
  const going = () => there.filter(({ id }) => !reasons.has(id))
  const isLedTo = (id: string, leaving: readonly { id: string }[]) => {
    const others = maps.filter((map) => !leaving.some((one) => one.id === map.id))
    return mapsLeadingTo(id, others, data.entityLibrary ?? []).length > 0
  }
  for (const one of there) {
    if (!isAsMade(one.made, one.now, one.entry)) reasons.set(one.id, 'changed')
    else if (one.id === beginsOn || isLedTo(one.id, there)) reasons.set(one.id, 'used')
  }
  for (let more = going(); more.length > 0; ) {
    const leaving = more
    more = leaving.filter(({ id }) => isLedTo(id, leaving))
    for (const { id } of more) reasons.set(id, 'need')
    if (more.length > 0) more = going()
  }
  const stay = there.flatMap(({ id, entry }): StayedMap[] => {
    const why = reasons.get(id)
    return why ? [{ entry, why }] : []
  })
  return { go: going().map(({ id }) => id), stay }
}

function isAsMade({ reference, data }: WholeMap, now: MapData, entry: MapReference): boolean {
  return isSameRoom(now, data) && sameJsonValue(entry.names, reference.names)
}

/** What people read of a map. */
export const mapNameIn = ({ id, name, names }: MapReference, language: string): string =>
  resolveText(names ?? name ?? id, language, language) || id

/**
 * The names of maps that are no longer as `changes` found them: one with such an id is there or can be brought back,
 * or somebody works on one that would go, or needs it. `maps` are the maps as they are with the rest of the call.
 */
export function mapsChangedSince(
  changes: readonly MapChange[],
  data: GameProjectData,
  maps: readonly MapData[],
  { taken, language }: { readonly taken: ReadonlySet<string>; readonly language: string },
): string[] {
  const clashing = changes.flatMap(({ id, after }) => (after && taken.has(id) ? [after.reference] : []))
  const { stay } = mapsParting(
    changes.flatMap(({ before }) => before ?? []),
    data,
    maps,
  )
  return [...clashing, ...stay.map(({ entry }) => entry)].map((entry) => mapNameIn(entry, language))
}

/** `maps` once `changes` are done. */
export function mapsAfter(maps: readonly MapData[], changes: readonly MapChange[]): MapData[] {
  const ids = new Set(changes.map(({ id }) => id))
  return [...maps.filter(({ id }) => !ids.has(id)), ...changes.flatMap(({ after }) => after?.data ?? [])]
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** Reads what came over the bus; `null` for what is no change of maps. */
export function readMapChanges(value: unknown = []): readonly MapChange[] | null {
  const isWhole = (one: unknown, id: unknown) =>
    one === null ||
    (isObject(one) && isObject(one.reference) && isObject(one.data) && one.reference.id === id && one.data.id === id)
  const isChange = (one: unknown): one is MapChange =>
    isObject(one) &&
    typeof one.id === 'string' &&
    isWhole(one.before, one.id) &&
    isWhole(one.after, one.id) &&
    (one.before === null) !== (one.after === null)
  return Array.isArray(value) && value.every(isChange) ? value : null
}

/** Whether every map is one a file of this game can hold, with the entities `library` on it, and there are not too many. */
export function areMapsFine(
  changes: readonly MapChange[],
  game: GameProjectResource,
  library: ReadonlySet<string>,
): boolean {
  const isOpened = ({ data }: WholeMap) => {
    try {
      assertMapPaths(data)
      MapFormat.validate(data)
      return true
    } catch {
      return false
    }
  }
  const isNew = ({ reference: { id, path, name, names }, data }: WholeMap) =>
    isPlainFilename(id) &&
    path === `./maps/${id}.json` &&
    typeof name === 'string' &&
    (names === undefined || isLocalizedText(names)) &&
    Math.max(data.columns, data.rows) <= MAX_MAP_SIDE &&
    areSheetsThere(data, game) &&
    areThingsFine(data, library)
  return (
    changes.length <= MAX_NEW_MAPS &&
    new Set(changes.map(({ id }) => id)).size === changes.length &&
    changes.every(({ before, after }) => (before ? isOpened(before) : !!after && isOpened(after) && isNew(after))) &&
    tilesOn(changes) <= MAX_NEW_TILES
  )
}

function areSheetsThere({ spriteSets = [], layers }: MapData, game: GameProjectResource): boolean {
  const own = new Set(spriteSets.map(({ id }) => id))
  return (
    [...own].every((id) => game.spriteSets.has(id)) &&
    layers.every(({ sprites = [] }) => sprites.every(({ spriteSetId }) => own.has(spriteSetId)))
  )
}

function areThingsFine(map: MapData, library: ReadonlySet<string>): boolean {
  const layers = new Set(map.layers.map(({ id }) => id))
  return (map.objectPlacements ?? []).every(({ inline, defId, layerId, tileX, tileY }) => {
    const isSomebody = inline ? GameProjectFormat.entityError(inline) === null : !!defId && library.has(defId)
    return isSomebody && layers.has(layerId) && isInBounds(map, tileX, tileY)
  })
}
