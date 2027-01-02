import type { Scene } from 'excalibur'
import { MapScene } from '../scenes/map.scene.ts'
import { ANY_MAP } from '../services/map-bounds.ts'
import { runsInside } from '../services/map-cut.ts'
import { isWorldAlive } from '../services/runtime-mode.ts'
import { addCells, removeCells, sharedCells, unzonedCells } from '../services/zone-cells.ts'
import type { MapData, ZoneData, ZoneInfo, ZoneRun } from '../types/data/index.ts'
import { type MapMusic, sameMusic } from '../types/data/MapData.ts'
import { isStableId } from '../types/data/stable-id.ts'
import { zoneCellsError, zoneInfoError } from '../types/data/ZoneData.ts'
import { EngineEvent } from '../types/index.ts'
import type { Command } from './types.ts'

/** Payload of {@link PaintZoneCommand}. All cells are runs in the form of `ZoneData.cells`. */
export interface PaintZonePayload {
  /** The zone the cells go to; `null` takes them out of every zone. */
  zoneId: string | null
  cells: ZoneRun[]
  /** Who held which of `cells` before — what `zoneCellsWithin` returns. */
  previous: { zoneId: string; cells: ZoneRun[] }[]
}

/**
 * Give cells to a zone, or to none. A cell has one zone, so painting takes it
 * from the zone that had it.
 *
 * `revert` moves only the cells that still are where this command put them. A
 * cell a peer has painted since stays the peer's, and because that rule reads
 * the map and not the clock, both sides end equal when an undo and a peer's
 * stroke cross on the wire. If a peer has deleted the zone, its cells are in
 * no zone now, and those go back.
 */
export class PaintZoneCommand implements Command<PaintZonePayload> {
  static readonly KIND = 'zone.paint'
  readonly kind = PaintZoneCommand.KIND

  constructor(readonly payload: PaintZonePayload) {}

  get label(): string {
    return this.payload.zoneId === null ? 'Erase zone' : 'Paint zone'
  }

  apply(scene: Scene): void {
    const map = this.mapOf(scene)
    if (!map) return
    const { zoneId } = this.payload
    const cells = runsInside(this.payload.cells, map)
    if (zoneId !== null && !map.zones?.some((zone) => zone.id === zoneId)) {
      console.warn(`[PaintZone] no zone has the id "${zoneId}" — command skipped`)
      return
    }
    map.zones = map.zones?.map((zone) => ({
      ...zone,
      cells: zone.id === zoneId ? addCells(zone.cells, cells) : removeCells(zone.cells, cells),
    }))
    dropEmptyList(map)
    sayAir(scene)
  }

  revert(scene: Scene): void {
    const map = this.mapOf(scene)
    if (!map?.zones) return
    const { zoneId, previous } = this.payload
    const cells = runsInside(this.payload.cells, map)
    const target = map.zones.find((zone) => zone.id === zoneId)
    const held = target ? sharedCells(cells, target.cells) : unzonedCells(map, cells)
    let left = held
    map.zones = map.zones.map((zone) => {
      const own = zone.id === zoneId ? removeCells(zone.cells, held) : zone.cells
      const back = sharedCells(left, previous.find((entry) => entry.zoneId === zone.id)?.cells ?? [])
      left = removeCells(left, back)
      return { ...zone, cells: addCells(own, back) }
    })
    sayAir(scene)
  }

  /** The map to write to, or `null` when this command does not fit it. */
  private mapOf(scene: Scene): MapData | null {
    const map = openMap(scene)
    if (!map) return null
    const problem = paintError(this.payload)
    if (problem) console.warn(`[PaintZone] ${problem} — command skipped`)
    return problem ? null : map
  }
}

/** Payload of {@link EditZoneCommand}. */
export interface EditZonePayload {
  zoneId: string
  /** `null` = the zone does not exist yet: this creates it, without cells. */
  before: ZoneInfo | null
  /** `null` = this deletes the zone. */
  after: ZoneInfo | null
  /** What a delete takes away beside `before`, for the way back. */
  removed?: { index: number; cells: ZoneRun[] }
}

/**
 * Create a zone, change its name, music or mood, or delete it.
 *
 * A change writes only the fields that differ between `before` and `after`,
 * and it never carries cells, so renaming a zone cannot undo what a peer
 * painted or which music or mood a peer chose. `revert` leaves a field alone
 * that a peer has changed since, like {@link PaintZoneCommand} does with cells.
 */
export class EditZoneCommand implements Command<EditZonePayload> {
  static readonly KIND = 'zone.edit'
  readonly kind = EditZoneCommand.KIND

  constructor(readonly payload: EditZonePayload) {}

  get label(): string {
    const { before, after } = this.payload
    if (!before) return `Add zone "${after?.name}"`
    return after ? `Edit zone "${after.name}"` : `Delete zone "${before.name}"`
  }

  apply(scene: Scene): void {
    const map = this.mapOf(scene)
    if (!map) return
    const { zoneId, before, after } = this.payload
    if (!after) removeZone(map, zoneId)
    else if (!before) insertZone(map, buildZone(zoneId, after, []))
    else this.change(map, before, after, false)
    sayAir(scene)
  }

  revert(scene: Scene): void {
    const map = this.mapOf(scene)
    if (!map) return
    const { zoneId, before, after, removed } = this.payload
    if (!before) removeZone(map, zoneId)
    else if (!after) insertZone(map, buildZone(zoneId, before, removed?.cells ?? []), removed?.index)
    else this.change(map, after, before, true)
    sayAir(scene)
  }

  private change(map: MapData, from: ZoneInfo, to: ZoneInfo, onlyIfUntouched: boolean): void {
    const zones = map.zones ?? []
    const index = zones.findIndex((zone) => zone.id === this.payload.zoneId)
    if (index < 0) {
      console.warn(`[EditZone] no zone has the id "${this.payload.zoneId}" — command skipped`)
      return
    }
    const zone = zones[index]
    const writesName = from.name !== to.name && !(onlyIfUntouched && zone.name !== from.name)
    const writesMusic = !sameMusic(from.music, to.music) && !(onlyIfUntouched && !sameMusic(zone.music, from.music))
    const writesMood = from.mood !== to.mood && !(onlyIfUntouched && zone.mood !== from.mood)
    const info = {
      ...zone,
      name: writesName ? to.name : zone.name,
      music: writesMusic ? to.music : zone.music,
      mood: writesMood ? to.mood : zone.mood,
    }
    zones[index] = buildZone(zone.id, info, zone.cells)
  }

  /** The map to write to, or `null` when this command does not fit it. */
  private mapOf(scene: Scene): MapData | null {
    const map = openMap(scene)
    if (!map) return null
    const problem = editError(this.payload)
    if (problem) console.warn(`[EditZone] ${problem} — command skipped`)
    return problem ? null : map
  }
}

/** Who stands there in a run hears and sees it now, without a step. */
function sayAir(scene: Scene): void {
  if (scene instanceof MapScene && isWorldAlive(scene)) scene.mapEvents.emit(EngineEvent.MAP_AIR_CHANGED, {})
}

/** The open map's data, or `null` off a realised `MapScene`. */
function openMap(scene: Scene): MapData | null {
  return scene instanceof MapScene ? (scene.mapResource?.mapData ?? null) : null
}

/**
 * A payload can come from a peer, and a zone that breaks the rules of the
 * format would keep the whole map from being saved. So both commands check
 * theirs before they touch the map: against {@link ANY_MAP}, and then they trim
 * it to the map, which may have been cut since the edit was made.
 */
export function paintError(payload: PaintZonePayload): string | null {
  if (!payload || !Array.isArray(payload.previous)) return 'the payload is not complete'
  for (const list of [payload.cells, ...payload.previous.map((entry) => entry?.cells)]) {
    const problem = zoneCellsError(list, ANY_MAP)
    if (problem) return problem
  }
  return null
}

export function editError(payload: EditZonePayload): string | null {
  if (!payload || !isStableId(payload.zoneId)) return 'the payload has no valid zone id'
  const { before, after, removed } = payload
  if (!before && !after) return 'the payload says neither what was nor what will be'
  const problem = (before ? zoneInfoError(before) : null) ?? (after ? zoneInfoError(after) : null)
  if (problem) return problem.message
  if (after) return null
  return Number.isInteger(removed?.index)
    ? zoneCellsError(removed?.cells, ANY_MAP)
    : 'a delete must say what it removed'
}

function copyMusic(music: MapMusic): MapMusic {
  const { volume, ...rest } = music
  return volume === undefined ? rest : { ...rest, volume }
}

/** One order of keys, so that equal zones are equal JSON. What `info` holds from a newer app stays. */
function buildZone(id: string, info: ZoneInfo & Partial<ZoneData>, cells: ZoneRun[]): ZoneData {
  const { id: _id, cells: _cells, name, music, mood, ...others } = info
  return { id, name, ...(music && { music: copyMusic(music) }), ...(mood && { mood }), ...others, cells }
}

/**
 * Put a zone in the list, at the end unless `index` says where. An id that is
 * there already stays as it is, and a cell that another zone has taken in the
 * meantime stays with that zone.
 */
function insertZone(map: MapData, zone: ZoneData, index = Number.POSITIVE_INFINITY): void {
  const zones = map.zones ?? []
  if (zones.some((existing) => existing.id === zone.id)) return
  map.zones = zones.toSpliced(Math.max(0, index), 0, { ...zone, cells: unzonedCells(map, runsInside(zone.cells, map)) })
}

function removeZone(map: MapData, zoneId: string): void {
  map.zones = map.zones?.filter((zone) => zone.id !== zoneId)
  dropEmptyList(map)
}

/** A map without zones has no `zones` key. */
function dropEmptyList(map: MapData): void {
  if (!map.zones?.length) delete map.zones
}
