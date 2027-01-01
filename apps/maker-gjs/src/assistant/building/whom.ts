import {
  basePlacementDefinition,
  type EntityDefinition,
  getComponentData,
  type MapData,
  type ObjectPlacement,
  placementOverridesFrom,
  resolvePlacementDefinition,
} from '@pixelrpg/engine'
import { readDoorTeleport } from '@pixelrpg/gjs/door-target'

import { refuse } from './faults.ts'
import type { Names } from './names.ts'
import { namesLike } from './near-words.ts'
import type { Place } from './places.ts'

/** Somebody or something of the game: wherever it is, or only where it stands. */
export interface Meant {
  readonly entity: EntityDefinition
  /** Absent = everywhere. */
  readonly there?: { readonly map: MapData; readonly placement: ObjectPlacement }
}

interface Standing {
  readonly map: MapData
  readonly placement: ObjectPlacement
  readonly entity: EntityDefinition
}

const isCalled = ({ id, name, names = {} }: EntityDefinition, word: string) =>
  [id, name, ...Object.values(names)].some((one) => one.trim().toLowerCase() === word.trim().toLowerCase())

const idsOf = (things: readonly EntityDefinition[]) => things.map(({ id }) => id).join(', ')
export const whereIs = ({ map, placement }: Required<Meant>['there']) =>
  `${map.id} ${placement.tileX},${placement.tileY}`

/** The same as a call takes it, `["village", 9, 7]`. */
export const placeToSend = ({ map, placement }: Required<Meant>['there']): string =>
  `["${map.id}", ${placement.tileX}, ${placement.tileY}]`

/** Somebody and where they stand, as the answers tell it and as `play` takes it: "Baker at village 9,7". */
const NAME_AT = /^(.+?)(?:\s+\([^)]*\))?\s+at\s+(?:(.+?)\s+)?(-?\d+)\s*,\s*(-?\d+)$/i

export function nameAndPlace(words: string) {
  const [, name, map, x, y] = NAME_AT.exec(words.trim()) ?? []
  return name === undefined ? null : { name, map, x: Number(x), y: Number(y) }
}

/**
 * Who reads "Door at village 9,7" writes it back as one name. Shows that call as the field `at` wants it, where such
 * a thing stands there; else whoever asks says what is wrong.
 */
export function refuseNameAndPlace(words: string, at: string, { draft }: Names): void {
  const said = nameAndPlace(words)
  if (!said) return
  const library = draft.data.entityLibrary ?? []
  const standing = draft.maps
    .filter((map) => said.map === undefined || isMapCalled(map, said.map, draft))
    .flatMap((map) => (map.objectPlacements ?? []).map((placement) => ({ map, placement })))
    .filter(({ placement }) => placement.tileX === said.x && placement.tileY === said.y)
    .filter(({ placement }) => {
      const entity = resolvePlacementDefinition(placement, library)
      return entity !== null && isCalled(entity, said.name)
    })
  const [there] = standing
  if (!there || new Set(standing.map(({ map }) => map)).size > 1) return
  const key = at.split('.').at(-1)
  refuse(at, `the place goes into a field of its own: "${key}": "${said.name}", "at": ${placeToSend(there)}`)
}

const isMapCalled = ({ id }: MapData, word: string, { data }: Names['draft']): boolean => {
  const { name = '', names = {} } = data.maps.find((one) => one.id === id) ?? {}
  return [id, name, ...Object.values(names)].some((one) => one.toLowerCase() === word.toLowerCase())
}

/**
 * Who is called `name`. One of the library is meant wherever it stands, unless
 * a place is said; what only stands on a map is known by its place.
 */
export function whoIsMeant(name: string, place: Place | null, at: string, names: Names): Meant {
  const { draft } = names
  const library = draft.data.entityLibrary ?? []
  const standing = draft.maps.flatMap((map) =>
    (map.objectPlacements ?? []).flatMap((placement): Standing[] => {
      const entity = resolvePlacementDefinition(placement, library)
      return entity ? [{ map, placement, entity }] : []
    }),
  )
  const called = standing.filter(({ entity }) => isCalled(entity, name))
  // `talks` of look_at_game takes name and place in one.
  const toSend = at === 'of' ? whereIs : placeToSend
  if (place) {
    const here = called.filter(
      ({ map, placement }) => map === place.map && placement.tileX === place.x && placement.tileY === place.y,
    )
    const [first, ...more] = here
    if (first && more.length === 0) return { entity: first.entity, there: first }
    if (first)
      return refuse(
        at,
        `several called "${name}" are there. Say which by its id: ${idsOf(here.map(({ entity }) => entity))}`,
      )
    const others = called.map(toSend).join(' · ')
    return refuse(
      at,
      `"${name}" is not at ${place.map.id} ${place.x},${place.y}. ${others ? `It is at: ${others}` : 'It is on no map'}`,
    )
  }
  const [known, ...more] = library.filter((entity) => isCalled(entity, name))
  if (known && more.length === 0) return { entity: known }
  const [only, ...others] = called.filter(({ placement }) => placement.inline)
  if (!known && only && others.length === 0) return { entity: only.entity, there: only }
  if (known || only) {
    const places = called.map(toSend).slice(0, 8).join(' · ')
    const byId = more.length > 0 ? ` by its id, ${idsOf([known, ...more])}, or` : ''
    const byPlace = at === 'of' ? `by its place, "${name} at …"` : 'with "at"'
    return refuse(at, `several are called "${name}". Say which${byId} ${byPlace}: ${places}`)
  }
  refuseNameAndPlace(name, at, names)
  const all = [...library, ...standing.map(({ entity }) => entity)].map((entity) => entity.name)
  return refuse(at, `there is nobody and nothing called "${name}". There are: ${namesLike(name, all)}`)
}

/** Whether somebody or something is called `name`, in the library or on a map. A door to `mapId` does not count. */
export const isAnybodyCalled = (name: string, { draft }: Names, mapId?: string): boolean => {
  const library = draft.data.entityLibrary ?? []
  const placed = draft.maps.flatMap(({ objectPlacements = [] }) =>
    objectPlacements.flatMap((one) => resolvePlacementDefinition(one, library) ?? []),
  )
  const isItsDoor = ({ components }: EntityDefinition) =>
    mapId !== undefined && readDoorTeleport(components)?.targetMapId === mapId
  return [...library, ...placed].some((entity) => isCalled(entity, name) && !isItsDoor(entity))
}

/** Puts `edited` where `meant` was. A thing of the library that is changed at one place keeps the rest from there. */
export function putBack({ entity, there }: Meant, edited: EntityDefinition, { draft }: Names): void {
  const { data } = draft
  if (!there) {
    data.entityLibrary = data.entityLibrary?.map((one) => (one.id === entity.id ? edited : one))
    return
  }
  const { map, placement } = there
  const base = basePlacementDefinition(placement, data.entityLibrary ?? [])
  const next = placement.inline ? { ...placement, inline: edited } : withOwn(placement, base ?? entity, edited)
  map.objectPlacements = map.objectPlacements?.map((one) => (one.id === placement.id ? next : one))
}

function withOwn(placement: ObjectPlacement, base: EntityDefinition, edited: EntityDefinition): ObjectPlacement {
  // A place cannot leave out what the library has, so there the lines are empty.
  const isLeftOut = getComponentData(base, 'dialogue') && !getComponentData(edited, 'dialogue')
  const components = isLeftOut ? [...edited.components, { type: 'dialogue', lines: [] }] : edited.components
  const { overrides: _old, ...rest } = placement
  const overrides = placementOverridesFrom(base, { ...edited, components })
  return overrides ? { ...rest, overrides } : rest
}

/** Wherever something of the library stands. */
export const standingOf = (defId: string, maps: readonly MapData[]): Required<Meant>['there'][] =>
  maps.flatMap((map) =>
    (map.objectPlacements ?? []).filter((one) => one.defId === defId).map((placement) => ({ map, placement })),
  )

/** Where it stands and has one of these components of its own, which a change for the whole game leaves. */
export const standingWithOwn = (defId: string, types: readonly string[], maps: readonly MapData[]) =>
  standingOf(defId, maps).filter(({ placement }) =>
    placement.overrides?.components?.some(({ type }) => types.includes(type)),
  )
