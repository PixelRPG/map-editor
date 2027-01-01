import {
  addCells,
  type MapData,
  removeCells,
  runsInside,
  sameJsonValue,
  sharedCells,
  type ZoneData,
  type ZoneRun,
  zoneSteps,
} from '@pixelrpg/engine'

import type { ProjectStore } from '../../services/project-store.ts'
import { areaWords } from './written-map.ts'

/** The areas with a name of one map that are others now, and only those. */
export interface AreaChange {
  readonly mapId: string
  readonly before: readonly ZoneData[]
  readonly after: readonly ZoneData[]
}

/** A map without areas says nothing of them. */
export function putAreas(map: MapData, zones: readonly ZoneData[]): void {
  if (zones.length > 0) map.zones = [...zones]
  else delete map.zones
}

/** What an edge of `after` cuts off is no change of its own. */
export function areasBetween(before: MapData, after: MapData): AreaChange[] {
  const inside = ({ zones = [] }: MapData) => zones.map((zone) => ({ ...zone, cells: runsInside(zone.cells, after) }))
  const [was, is] = [before, after].map(inside)
  const others = (all: readonly ZoneData[], those: readonly ZoneData[]) =>
    all.filter((zone) => !sameJsonValue(zone.cells, those.find(({ id }) => id === zone.id)?.cells))
  const change = { mapId: after.id, before: others(was, is), after: others(is, was) }
  return change.before.length + change.after.length > 0 ? [change] : []
}

/** The same in the game, with the steps of the tools. */
export function changeAreas(store: ProjectStore, { mapId, before, after }: AreaChange): void {
  for (const step of zoneSteps(before, after)) store.editMap(mapId, step)
}

/** Gives a map of the copy the tiles of its areas back. `false`: one of them belongs to another area by now. */
export function areasTakenBack(maps: readonly MapData[], { mapId, before, after }: AreaChange): boolean {
  const map = maps.find(({ id }) => id === mapId)
  if (!map) return true
  const cellsOf = (zones: readonly ZoneData[], id: string) => zones.find((zone) => zone.id === id)?.cells ?? []
  const less = (cells: readonly ZoneRun[], zones: readonly ZoneData[]) =>
    zones.reduce<ZoneRun[]>((left, zone) => removeCells(left, zone.cells), [...cells])
  const now = map.zones ?? []
  // Without what came by it: a new one goes whole, if nobody made it larger.
  const isNew = ({ id }: ZoneData) => after.some((zone) => zone.id === id) && !before.some((zone) => zone.id === id)
  const gained = (id: string) => removeCells(cellsOf(after, id), cellsOf(before, id))
  const isThere = after.every(({ id }) => sameJsonValue(sharedCells(cellsOf(now, id), gained(id)), gained(id)))
  const left = now.map((zone) => ({ ...zone, cells: removeCells(zone.cells, gained(zone.id)) }))
  const lost = before.map((zone) => ({ ...zone, cells: removeCells(zone.cells, cellsOf(after, zone.id)) }))
  const isFree = lost.every(({ cells }) => sameJsonValue(less(cells, left), cells))
  const isLarger = left.some((zone) => isNew(zone) && zone.cells.length > 0)
  if (!isThere || !isFree || isLarger) return false
  const back = left.flatMap((zone) =>
    isNew(zone) ? [] : [{ ...zone, cells: addCells(zone.cells, cellsOf(lost, zone.id)) }],
  )
  putAreas(map, [...back, ...lost.filter(({ id }) => !now.some((zone) => zone.id === id))])
  return true
}

/** `the area "Bakery" of village, 10,4..16,10`, for each that has other tiles now. */
export function areasTold({ mapId, before, after }: AreaChange): { title: 'Changed' | 'Gone'; words: string }[] {
  const called = ({ name }: ZoneData) => `the area "${name}" of ${mapId}`
  const tilesOf = (cells: readonly ZoneRun[]) =>
    cells.flatMap(([y, first, last]) => [
      { x: first, y },
      { x: last, y },
    ])
  return [
    ...after.map((zone) => ({
      title: 'Changed' as const,
      words: `${called(zone)}, ${zone.cells.length > 0 ? areaWords(tilesOf(zone.cells)) : 'which has no tile left'}`,
    })),
    ...before
      .filter(({ id }) => !after.some((zone) => zone.id === id))
      .map((zone) => ({ title: 'Gone' as const, words: called(zone) })),
  ]
}
