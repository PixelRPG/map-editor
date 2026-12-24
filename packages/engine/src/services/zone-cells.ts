import type { MapData, ZoneData, ZoneRun } from '../types/data/index.ts'
import type { TileCoord } from './actor-tile.ts'

/**
 * `runs` together with `added`, as sorted runs that are as long as they can
 * be. Both may come in any order and may overlap, so this also turns loose
 * cells into runs: `addCells([], cells.map(({ x, y }) => [y, x, x]))`.
 */
export function addCells(runs: readonly ZoneRun[], added: readonly ZoneRun[]): ZoneRun[] {
  const result: ZoneRun[] = []
  for (const run of [...runs, ...added].sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    const open = result.at(-1)
    if (open && open[0] === run[0] && run[1] <= open[2] + 1) {
      result[result.length - 1] = [open[0], open[1], Math.max(open[2], run[2])]
    } else {
      result.push(run)
    }
  }
  return result
}

/** `runs` without the cells of `removed`. Both must be sorted, as {@link ZoneData.cells} is. */
export function removeCells(runs: readonly ZoneRun[], removed: readonly ZoneRun[]): ZoneRun[] {
  const result: ZoneRun[] = []
  let next = 0
  for (const [row, first, last] of runs) {
    while (next < removed.length && isBefore(removed[next], row, first)) next++
    let from = first
    for (let i = next; i < removed.length && removed[i][0] === row && removed[i][1] <= last; i++) {
      if (removed[i][1] > from) result.push([row, from, removed[i][1] - 1])
      from = removed[i][2] + 1
    }
    if (from <= last) result.push([row, from, last])
  }
  return result
}

/** The cells that are in both. Both must be sorted. */
export function sharedCells(a: readonly ZoneRun[], b: readonly ZoneRun[]): ZoneRun[] {
  return removeCells(a, removeCells(a, b))
}

/** The part of `cells` that is in no zone. */
export function unzonedCells(map: Pick<MapData, 'zones'>, cells: readonly ZoneRun[]): ZoneRun[] {
  return (map.zones ?? []).reduce((left, zone) => removeCells(left, zone.cells), [...cells])
}

/** Which of `cells` each zone holds: what a `zone.paint` over them has to remember for its undo. */
export function zoneCellsWithin(
  map: Pick<MapData, 'zones'>,
  cells: readonly ZoneRun[],
): { zoneId: string; cells: ZoneRun[] }[] {
  return (map.zones ?? [])
    .map((zone) => ({ zoneId: zone.id, cells: sharedCells(zone.cells, cells) }))
    .filter((held) => held.cells.length > 0)
}

/** The zone at a tile, or `null`. */
export function zoneAt(map: Pick<MapData, 'zones'>, x: number, y: number): ZoneData | null {
  return (
    map.zones?.find((zone) => zone.cells.some(([row, first, last]) => row === y && first <= x && x <= last)) ?? null
  )
}

/**
 * What a place says about itself while the hero stands on `tile`: what `read`
 * finds in the zone there, else in the map. The one rule for everything a zone
 * can say instead of its map.
 */
export function ofPlace<M extends Pick<MapData, 'zones'>, T>(
  map: M,
  tile: TileCoord | null,
  read: (place: M | ZoneData) => T | null | undefined,
): T | null {
  const zone = tile && zoneAt(map, tile.tileX, tile.tileY)
  return (zone && read(zone)) ?? read(map) ?? null
}

/** Does `run` end before the cell at `row`, `column`? */
function isBefore(run: ZoneRun, row: number, column: number): boolean {
  return run[0] < row || (run[0] === row && run[2] < column)
}
