import {
  applyToClosedMap,
  boundsOf,
  contentOutside,
  type MapBounds,
  mapBottom,
  type MapContent,
  type MapData,
  mapLeft,
  mapRight,
  mapTop,
  PaintZoneCommand,
  ResizeMapCommand,
  sameBounds,
  sameJsonValue,
} from '@pixelrpg/engine'

import type { ProjectStore } from '../../services/project-store.ts'
import { mapOnData, type Sheets } from './map-canvas.ts'

/**
 * Another size for a map. It gets all its new room first and loses what goes
 * last, so that whoever stands on a part that goes can walk off it in between.
 */
export interface SizeChange {
  readonly mapId: string
  readonly before: MapBounds
  /** Around `before` and `after`. */
  readonly room: MapBounds
  readonly after: MapBounds
  /** What lies on the new part before anybody does something there. */
  readonly laid: MapContent
  /** The areas with a name that are on the new part. */
  readonly zones: MapContent['zones']
  /** What the cut takes away. */
  readonly gone: MapContent
}

/** The smallest map that has all of `a` and all of `b`. */
export function around(a: MapBounds, b: MapBounds): MapBounds {
  const [x, y] = [Math.min(mapLeft(a), mapLeft(b)), Math.min(mapTop(a), mapTop(b))]
  const [right, bottom] = [Math.max(mapRight(a), mapRight(b)), Math.max(mapBottom(a), mapBottom(b))]
  return boundsOf({ columns: right - x, rows: bottom - y, origin: { x, y } })
}

/** Gives the copy `map` other edges, as the maker does: at the new ones the ground goes on. */
export function resize(map: MapData, to: MapBounds, sheets: Sheets): void {
  if (sameBounds(map, to)) return
  const resource = mapOnData(map, sheets)
  applyToClosedMap(resource, { command: ResizeMapCommand.of(resource, to), direction: 'apply' })
}

/** How the size changed, and `before` with the new room: whatever else is different was done there. */
export function sizeBetween(before: MapData, after: MapData, sheets: Sheets): { roomy: MapData; size?: SizeChange } {
  if (sameBounds(before, after)) return { roomy: before }
  const room = around(before, after)
  const roomy = structuredClone(before)
  resize(roomy, room, sheets)
  const size: SizeChange = {
    ...{ mapId: after.id, before: boundsOf(before), room, after: boundsOf(after) },
    laid: contentOutside(roomy, before),
    zones: contentOutside({ ...after, layers: [], objectPlacements: [] }, before).zones,
    gone: contentOutside(roomy, after),
  }
  return { roomy, size }
}

/** The first half of a change of size: the room. */
export function makeRoom(store: ProjectStore, { mapId, before, room, zones }: SizeChange): void {
  if (!sameBounds(before, room)) store.resizeMap(mapId, room)
  for (const { zoneId, cells } of zones) {
    store.editMap(mapId, () => new PaintZoneCommand({ zoneId, cells, previous: [] }))
  }
}

/** The other half: the cut. */
export function cut(store: ProjectStore, { mapId, room, after }: SizeChange): void {
  if (!sameBounds(room, after)) store.resizeMap(mapId, after)
}

/** Puts what was cut off the copy `map` back, `false` when it has another size by now. */
export function uncut(map: MapData, { room, after, gone }: SizeChange, sheets: Sheets): boolean {
  if (!sameBounds(map, after)) return false
  if (sameBounds(room, after)) return true
  const command = new ResizeMapCommand({ before: room, after, gone: structuredClone(gone) })
  applyToClosedMap(mapOnData(map, sheets), { command, direction: 'revert' })
  return true
}

/** Takes the new room off the copy `map` again, `false` when something else is there by now. */
export function takeRoom(map: MapData, { before, laid }: SizeChange, sheets: Sheets): boolean {
  const { tiles, things, zones } = contentOutside(map, before)
  if (things.length > 0 || zones.length > 0 || !sameJsonValue(tiles, laid.tiles)) return false
  resize(map, before, sheets)
  return true
}
