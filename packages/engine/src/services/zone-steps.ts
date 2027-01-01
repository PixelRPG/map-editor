import { EditZoneCommand, PaintZoneCommand } from '../commands/zone.command.ts'
import type { Command } from '../commands/types.ts'
import type { MapData, ZoneData, ZoneInfo } from '../types/data/index.ts'
import { removeCells, zoneCellsWithin } from './zone-cells.ts'

/** One step on a map as it is when its turn comes; `null` where there is nothing left to do. */
export type ZoneStep = (map: MapData) => Command | null

const infoOf = ({ id: _id, cells: _cells, ...info }: ZoneData): ZoneInfo => structuredClone(info)

/** What makes the areas `before` of a map to those of `after`, as the tools do it. What is the same in both is not named. */
export function zoneSteps(before: readonly ZoneData[], after: readonly ZoneData[]): ZoneStep[] {
  const cellsIn = (zones: readonly ZoneData[], id: string) => zones.find((zone) => zone.id === id)?.cells ?? []
  const isIn = (zones: readonly ZoneData[], id: string) => zones.some((zone) => zone.id === id)
  const gone = before.filter(({ id }) => !isIn(after, id))
  const come = after.filter(({ id }) => !isIn(before, id))
  const lost = before.flatMap(({ id, cells }) => {
    const left = after.reduce((some, zone) => removeCells(some, zone.cells), cells)
    return isIn(after, id) && left.length > 0 ? [left] : []
  })
  const painted = after.flatMap(({ id, cells }) => {
    const gained = removeCells(cells, cellsIn(before, id))
    return gained.length > 0 ? [{ zoneId: id, cells: gained }] : []
  })
  return [
    ...gone.map(
      ({ id }): ZoneStep =>
        (map) => {
          const index = map.zones?.findIndex((zone) => zone.id === id) ?? -1
          const zone = map.zones?.[index]
          if (!zone) return null
          const removed = { index, cells: structuredClone(zone.cells) }
          return new EditZoneCommand({ zoneId: id, before: infoOf(zone), after: null, removed })
        },
    ),
    ...come.map(
      (zone): ZoneStep =>
        () => {
          return new EditZoneCommand({ zoneId: zone.id, before: null, after: infoOf(zone) })
        },
    ),
    ...[...lost.map((cells) => ({ zoneId: null, cells })), ...painted].map(
      ({ zoneId, cells }): ZoneStep =>
        (map) =>
          new PaintZoneCommand({ zoneId, cells: [...cells], previous: zoneCellsWithin(map, cells) }),
    ),
  ]
}
