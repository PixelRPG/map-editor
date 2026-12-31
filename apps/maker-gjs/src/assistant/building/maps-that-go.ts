import {
  boundsOf,
  isInBounds,
  type MapBounds,
  mapBottom,
  type MapData,
  mapLeft,
  mapRight,
  mapTop,
  resolvePlacementDefinition,
} from '@pixelrpg/engine'
import { readDoorTeleport } from '@pixelrpg/gjs/door-target'

import { KEPT_DAYS } from '../../services/deleted-parts.ts'
import { cutCheck } from '../../services/map-size.ts'
import type { GameFacts } from '../game-facts.ts'
import type { Difference } from './difference.ts'
import type { Draft, GoingLast } from './draft.ts'
import { Faults, refuse } from './faults.ts'
import { resize } from './sizes.ts'
import { isOnlyDoor, type Way, wayTold, waysTo } from './ways-to.ts'
import type { Work } from './work.ts'

const NOWHERE: MapBounds = { columns: 0, rows: 0 }
/** So many are named; the rest is counted. */
const TOLD = 12

/**
 * Takes the maps, and the parts of maps, off the copy that a call wants gone. It
 * is the last it does: whoever walks off them, and a door that leads elsewhere
 * from now on, may come before or after it in the call.
 */
export function takeMapsAway(work: Work, faults: Faults): void {
  const { draft } = work.names
  const whole = draft.goingLast.filter(({ to }) => !to)
  for (const one of whole) faults.try(() => checkMap(one, draft))
  for (const { mapId } of whole) takeMap(mapId, draft)
  for (const one of draft.goingLast) if (one.to) faults.try(() => cutMap(one, one.to as MapBounds, work))
}

function checkMap({ mapId, at, withAll }: GoingLast, draft: Draft): void {
  const { data, maps, goingLast } = draft
  const map = maps.find(({ id }) => id === mapId)
  if (!map) return
  const goes = (id?: string) => goingLast.some((one) => !one.to && one.mapId === id)
  const ways = waysTo(mapId, draft).filter(({ from }) => !goes(from?.map.id))
  const [doors, others] = [ways.filter(isOnlyDoor), ways.filter((way) => !isOnlyDoor(way))]
  refuseWhere(at, [
    ...(maps.every(({ id }) => goes(id)) ? ['a game needs a map, and no other one is left'] : []),
    ...(data.startup.initialMapId === mapId
      ? [`the game begins on it. {"begin": ["map", column, row]} in the same call puts that elsewhere`]
      : []),
    ...(others.length > 0
      ? [`one gets there by ${allTold(others)}, and that would lead nowhere. Change it in the same call`]
      : []),
    ...(withAll ? [] : wouldGo(lostWith(map, NOWHERE, draft), doors)),
  ])
}

/** What others still need of whoever was there is told by `still-used.ts`. */
function takeMap(mapId: string, draft: Draft): void {
  const { data, maps, notes } = draft
  const index = maps.findIndex(({ id }) => id === mapId)
  if (index < 0) return
  const doors = new Set(waysTo(mapId, draft).flatMap((way) => (isOnlyDoor(way) ? way.from?.placement : []) ?? []))
  const [gone] = maps.splice(index, 1)
  data.maps = data.maps.filter(({ id }) => id !== mapId)
  for (const map of maps) {
    if (map.objectPlacements?.some((one) => doors.has(one))) {
      map.objectPlacements = map.objectPlacements.filter((one) => !doors.has(one))
    }
  }
  const stands = new Set(maps.flatMap(({ objectPlacements = [] }) => objectPlacements.map(({ defId }) => defId)))
  const left = new Set(gone.objectPlacements?.flatMap(({ defId }) => (defId && !stands.has(defId) ? [defId] : [])))
  const names = (data.entityLibrary ?? []).filter(({ id }) => left.has(id)).map(({ name }) => name)
  if (names.length > 0) notes.push(`On no map now, and still in the library: ${names.join(', ')}.`)
}

/** Where a person finds the maps that went. An installed maker has a data folder of its own. */
export function keptMaps({ maps }: Difference): string[] {
  if (maps.every(({ after }) => after)) return []
  return [
    `The maker of this workspace can bring the map back for ${KEPT_DAYS} days, under "Deleted maps". An installed one does not list it.`,
  ]
}

function cutMap({ mapId, at, withAll }: GoingLast, to: MapBounds, { names, sheets }: Work): void {
  const { draft } = names
  const map = draft.maps.find(({ id }) => id === mapId)
  if (!map) return
  const isCut = ({ tileX, tileY }: { tileX: number; tileY: number }) =>
    isInBounds(map, tileX, tileY) && !isInBounds(to, tileX, tileY)
  // A door that goes with the cut leads nobody any more.
  const ways = waysTo(mapId, draft, isCut).filter(({ from }) => from?.map !== map || !isCut(from.placement))
  const { block } = cutCheck(map, draft.data, draft.maps)(to)
  refuseWhere(at, [
    ...(block?.kind === 'start' ? ['the hero begins on the part that would go. {"begin": …} puts that elsewhere'] : []),
    ...(ways.length > 0
      ? [`on the part that would go one comes out by ${allTold(ways)}. Lead that elsewhere in the same call`]
      : []),
    ...(withAll ? [] : wouldGo(lostWith(map, to, draft), [])),
  ])
  resize(map, to, sheets)
}

/** A line for each reason, so that one call can mend all of them. */
function refuseWhere(at: string, reasons: readonly string[]): void {
  const faults = new Faults()
  for (const why of reasons) faults.try(() => refuse(at, `${why}.`))
  faults.end()
}

const allTold = (ways: readonly Way[]) => [...new Set(ways.map(wayTold))].join(' · ')

function wouldGo(lost: readonly string[], doors: readonly Way[]): string[] {
  const told = [
    ...(lost.length > 0 ? [`with it would go ${lost.join(' · ')}`] : []),
    ...(doors.length > 0 ? [`the doors to it would go, ${allTold(doors)}`] : []),
  ]
  return told.length > 0 ? [`${told.join('; ')}. "with_all": true says that this is meant`] : []
}

/** What is on `map` outside of `kept`: whoever stands there by name, and what somebody painted. The ways out are no loss. */
export function lostWith(map: MapData, kept: MapBounds, { data, maps }: GameFacts): string[] {
  const { tiles, zones } = cutCheck(map, data, maps)(kept).loss
  const things = (map.objectPlacements ?? []).flatMap((one) => {
    const thing = resolvePlacementDefinition(one, data.entityLibrary ?? [])
    const isWayOut = kept === NOWHERE && readDoorTeleport(thing?.components) !== null
    return isInBounds(kept, one.tileX, one.tileY) || isWayOut
      ? []
      : [`${thing?.name ?? 'something'} at ${one.tileX},${one.tileY}`]
  })
  return [
    ...things.slice(0, TOLD),
    ...(things.length > TOLD ? [`${things.length - TOLD} more`] : []),
    ...(tiles > 0 ? [`${tiles} painted ${tiles === 1 ? 'tile' : 'tiles'}`] : []),
    ...(zones > 0 ? [`${zones === 1 ? 'an area' : `${zones} areas`} with a name, or a part of it`] : []),
  ]
}

/** `columns 0 to 23, rows -2 to 13`. */
export function edgesTold(bounds: MapBounds): string {
  const { columns, rows } = boundsOf(bounds)
  const range = (from: number, to: number) => `${from} to ${to - 1}`
  return `${columns} columns, ${range(mapLeft(bounds), mapRight(bounds))}, ${rows} rows, ${range(mapTop(bounds), mapBottom(bounds))}`
}
