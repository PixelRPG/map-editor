import { type MapMusic, mapMusicError } from './MapData'
import type { MapMood } from './MapMood'
import { isStableId } from './stable-id'
import { isInBounds, type MapBounds } from '../../services/map-bounds.ts'

/** Cells side by side in one row: `[row, first column, last column]`, both ends included. */
export type ZoneRun = readonly [row: number, first: number, last: number]

/** What an author says about a zone, apart from where it is. */
export interface ZoneInfo {
  name: string
  /** Plays instead of the map's own music while the hero is in the zone. */
  music?: MapMusic
  /** Instead of the map's own mood while the hero is in the zone; `clear` = full light. */
  mood?: MapMood
}

/** A named area of one map. A cell belongs to one zone at most. */
export interface ZoneData extends ZoneInfo {
  id: string
  /**
   * Sorted by row, then column, and as long as they can be: neighbours are
   * one run. The same area is therefore the same JSON on every peer.
   */
  cells: ZoneRun[]
}

/** Which field of a zone is wrong, and why. */
export interface ZoneFieldError {
  field: 'id' | 'name' | 'music' | 'cells'
  message: string
}

/**
 * Why `value` is not a {@link ZoneInfo}, or `null` when it is. A mood this
 * build does not know is no reason, see `mapMoodWarning`.
 */
export function zoneInfoError(value: unknown): ZoneFieldError | null {
  const info = (value ?? {}) as Record<string, unknown>
  if (typeof info.name !== 'string' || info.name.trim() === '') {
    return { field: 'name', message: 'name must be a text that is not empty' }
  }
  const message = info.music === undefined ? null : mapMusicError(info.music)
  return message ? { field: 'music', message } : null
}

/**
 * Why `value` is not a list of runs in the form {@link ZoneData.cells} asks
 * for, or `null` when it is. A list that passes has fewer runs than the map
 * has cells, so nothing a peer sends can make the map grow without end.
 */
export function zoneCellsError(value: unknown, map: MapBounds): string | null {
  if (!Array.isArray(value)) return 'cells must be an array'
  let previousRow = Number.NEGATIVE_INFINITY
  let previousLast = Number.NEGATIVE_INFINITY
  for (const [index, run] of value.entries()) {
    if (!Array.isArray(run) || run.length !== 3 || !run.every(Number.isInteger)) {
      return `cells[${index}] must be [row, first column, last column]`
    }
    const [row, first, last] = run
    if (first > last) return `cells[${index}] ends before it begins`
    if (!isInBounds(map, first, row) || !isInBounds(map, last, row)) return `cells[${index}] is outside the map`
    if (row < previousRow || (row === previousRow && first <= previousLast + 1)) {
      return `cells[${index}] must come after the run before it, with a gap between them`
    }
    previousRow = row
    previousLast = last
  }
  return null
}

/** Why `value` is not a zone of `map`, or `null` when it is. */
export function zoneError(value: unknown, map: MapBounds): ZoneFieldError | null {
  const zone = (value ?? {}) as Record<string, unknown>
  if (!isStableId(zone.id)) return { field: 'id', message: 'id must be a short lower-case id' }
  const message = zoneCellsError(zone.cells, map)
  return zoneInfoError(value) ?? (message ? { field: 'cells', message } : null)
}
