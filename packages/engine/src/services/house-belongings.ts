/**
 * What belongs to a house on a map though it is no tile and no thing of it: an area with a name, and
 * where the camera looks in a scene. Neither says so, so it is known by where it lies.
 */

import type { ListPlace, LookTile } from '../format/looks.ts'
import type { MapData, ObjectPlacement, ZoneData, ZoneRun } from '../types/data/index.ts'
import { unusedId } from '../types/data/stable-id.ts'
import type { MapBounds } from './map-bounds.ts'
import { runsInside } from './map-cut.ts'
import { isInArea, type PieceArea, type TilePoint } from './map-piece.ts'
import { removeCells } from './zone-cells.ts'

/** So many tiles around a house an area of it may reach: one for a bakery has the tile before its door in it, too. */
const RIM = 1

/** Areas on two maps, or twice those of the same one. */
export interface MovedZones {
  readonly from: readonly ZoneData[]
  readonly to: readonly ZoneData[]
  /** The ones that went, as they are now. */
  readonly along: readonly ZoneData[]
}

type ZonedMap = Pick<MapData, 'id' | 'zones'> & MapBounds

/** The areas of a house: they touch it, and no tile of them is further from it than {@link RIM}. */
export function zonesOfHouse({ zones = [] }: Pick<MapData, 'zones'>, area: PieceArea): readonly ZoneData[] {
  const { x, y, columns, rows } = area
  const bounds = (rim: number): MapBounds => ({
    columns: columns + 2 * rim,
    rows: rows + 2 * rim,
    origin: { x: x - rim, y: y - rim },
  })
  const isNear = ({ cells }: ZoneData) =>
    runsInside(cells, bounds(0)).length > 0 && removeCells(cells, runsInside(cells, bounds(RIM))).length === 0
  return zones.filter(isNear)
}

/**
 * The areas of both maps once the house that stood on `area` has its top left tile at `at`. One of its own
 * goes as a whole, or not at all: a part of one over the whole square would be a hole in it. Where
 * it comes to, it counts before another one; what reaches over the edge of the map is cut. A copy leaves the
 * first where it is, and has a name of its own.
 */
export function withZonesMoved(
  from: ZonedMap,
  to: ZonedMap,
  area: PieceArea,
  at: TilePoint,
  how: 'move' | 'copy' = 'move',
): MovedZones {
  const own = zonesOfHouse(from, area)
  const isCopy = how === 'copy'
  const isMoveHere = from.id === to.id && !isCopy
  const [dx, dy] = [at.x - area.x, at.y - area.y]
  const shifted = ({ cells }: ZoneData): ZoneRun[] =>
    runsInside(
      cells.map(([row, first, last]): ZoneRun => [row + dy, first + dx, last + dx]),
      to,
    )
  const taken = [...(to.zones ?? [])]
  const along = own.map((zone): ZoneData => {
    const cells = shifted(zone)
    const id = isMoveHere ? zone.id : unusedId(taken, zone.id)
    const moved = { ...zone, id, name: isCopy ? unusedName(taken, zone.name) : zone.name, cells }
    taken.push(moved)
    return moved
  })
  const without = (zone: ZoneData): ZoneData => ({
    ...zone,
    cells: along.reduce<ZoneRun[]>((left, { cells }) => removeCells(left, cells), [...zone.cells]),
  })
  if (isMoveHere) {
    const now = (from.zones ?? []).map((zone) => along[own.indexOf(zone)] ?? without(zone))
    return { from: now, to: now, along }
  }
  return {
    from: isCopy ? (from.zones ?? []) : (from.zones ?? []).filter((zone) => !own.includes(zone)),
    to: [...(to.zones ?? []).map(without), ...along],
    along,
  }
}

/** "Bakery 2" beside "Bakery": a number is the same in every language. */
function unusedName(taken: readonly ZoneData[], name: string): string {
  const names = new Set(taken.map((zone) => zone.name))
  const base = name.replace(/ \d+$/, '')
  let number = 2
  while (names.has(`${base} ${number}`)) number += 1
  return `${base} ${number}`
}

/** Which way a house went, for what looks at it. */
export interface LookedAtHouse {
  readonly mapId: string
  /** Where it stood, its roof too: a scene that shows the roof means the house. */
  readonly area: PieceArea
  readonly to: TilePoint & { readonly mapId: string }
  /** What went along. */
  readonly things: readonly Pick<ObjectPlacement, 'id'>[]
}

/**
 * Where the camera looks once a house stands elsewhere. Asked with the places a list runs at, as they were
 * before: `null` where that can be anywhere. It answers the way of a tile, and whether that is certain:
 * a list that runs somewhere else as well may mean a tile of another map, and stays.
 */
export function looksWithHouse({ mapId, area, to, things }: LookedAtHouse) {
  const gone = new Set(things.map(({ id }) => id))
  // A list that stays behind cannot look at another map.
  const isOfHouse = (at: ListPlace) => at.mapId === mapId && (to.mapId === mapId || gone.has(at.placementId))
  return (places: readonly ListPlace[] | null) => {
    const isHere = places === null || places.some((at) => at.mapId === mapId)
    return {
      isCertain: places !== null && isHere && places.every(isOfHouse),
      moved: ({ tileX, tileY }: LookTile): LookTile | null =>
        isHere && isInArea(area, { x: tileX, y: tileY })
          ? { tileX: to.x + tileX - area.x, tileY: to.y + tileY - area.y }
          : null,
    }
  }
}
