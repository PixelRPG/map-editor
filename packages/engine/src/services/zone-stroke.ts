import { PaintZoneCommand } from '../commands/zone.command.ts'
import type { MapData, ZoneRun } from '../types/data/index.ts'
import { computeFloodFillRegion, type GridCell } from './flood-fill.ts'
import { boundsIndex } from './map-bounds.ts'
import { addCells, removeCells, unzonedCells, zoneCellsWithin } from './zone-cells.ts'

/** The cells one drag has crossed. The map does not change before the drag ends. */
export class ZoneStroke {
  readonly cells: GridCell[] = []
  private readonly seen = new Set<string>()

  /** @param zoneId The zone the cells go to; `null` takes them out of every zone. */
  constructor(readonly zoneId: string | null) {}

  /** Add a cell. `false` when the drag has been there. */
  claim({ x, y }: GridCell): boolean {
    const key = `${x},${y}`
    if (this.seen.has(key)) return false
    this.seen.add(key)
    this.cells.push({ x, y })
    return true
  }
}

/**
 * The command that gives `cells` to a zone, or with `null` to none. It holds
 * only the cells that change, read from the map as it is now, so what a peer
 * did during the drag is in it. `null` when nothing would change, or when the
 * zone is gone.
 */
export function buildZonePaintCommand(
  map: Pick<MapData, 'zones'>,
  zoneId: string | null,
  cells: readonly GridCell[],
): PaintZoneCommand | null {
  const runs = addCells(
    [],
    cells.map(({ x, y }): ZoneRun => [y, x, x]),
  )
  const zone = map.zones?.find(({ id }) => id === zoneId)
  if (zoneId !== null && !zone) return null
  const changed = removeCells(runs, zone ? zone.cells : unzonedCells(map, runs))
  if (changed.length === 0) return null
  return new PaintZoneCommand({ zoneId, cells: changed, previous: zoneCellsWithin(map, changed) })
}

/** The area around `origin` that is all in one zone, or all in none. */
export function zoneFillCells(
  map: Pick<MapData, 'zones' | 'columns' | 'rows' | 'origin'>,
  origin: GridCell,
): GridCell[] {
  // Asking `zoneAt` for each cell would walk every zone again each time.
  const owners = new Map<number, string>()
  for (const zone of map.zones ?? []) {
    for (const { x, y } of zoneGridCells(zone.cells)) owners.set(boundsIndex(map, x, y), zone.id)
  }
  return computeFloodFillRegion(origin, map, (x, y) => owners.get(boundsIndex(map, x, y)) ?? '')
}

/** Runs as single cells. */
export function zoneGridCells(runs: readonly ZoneRun[]): GridCell[] {
  return runs.flatMap(([y, first, last]) => Array.from({ length: last - first + 1 }, (_, i) => ({ x: first + i, y })))
}
