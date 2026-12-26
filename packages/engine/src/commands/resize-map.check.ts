import { ANY_MAP, isInBounds, type MapBounds, MAX_MAP_SIDE, MIN_MAP_SIDE } from '../services/map-bounds.ts'
import type { PackedTiles } from '../services/map-cut.ts'
import type { NewGround } from '../services/new-ground.ts'
import { mapOriginError } from '../types/data/MapData.ts'
import { isObjectPlacement } from '../types/data/ObjectPlacement.ts'
import { zoneCellsError } from '../types/data/ZoneData.ts'
import type { ResizeMapPayload } from './resize-map.command.ts'

/** As many tiles as sixteen full layers of the largest map: more than any cut takes, and still quickly laid. */
const MOST_TILES = 16 * MAX_MAP_SIDE * MAX_MAP_SIDE

/** Whole numbers within the limits of a map. */
export function isMapSize(bounds: MapBounds | undefined): bounds is MapBounds {
  if (!bounds) return false
  const { columns, rows, origin } = bounds
  const isSide = (side: unknown) =>
    Number.isInteger(side) && (side as number) >= MIN_MAP_SIDE && (side as number) <= MAX_MAP_SIDE
  return isSide(columns) && isSide(rows) && (origin === undefined || mapOriginError(origin) === null)
}

/**
 * Why `payload` is not a resize, or `null` when it is. It can come from a peer:
 * a wrong thing in it would keep the map from being saved, and a few huge
 * numbers would keep the app busy for ever.
 */
export function resizeError(payload: ResizeMapPayload | null | undefined): string | null {
  if (!payload || !isMapSize(payload.before) || !isMapSize(payload.after)) return 'no map can have this size'
  const { gone } = payload
  const wrongGround = newGroundError(payload)
  if (wrongGround) return wrongGround
  if (gone === undefined) return null
  if (!Array.isArray(gone?.tiles) || !Array.isArray(gone.things) || !Array.isArray(gone.zones)) {
    return 'what was cut off is not complete'
  }
  if (gone.order !== undefined && !(Array.isArray(gone.order) && gone.order.every(isId))) return 'the order has no ids'
  if (!gone.things.every(isObjectPlacement) || hasTwice(gone.things.map(({ id }) => id))) return 'a thing is wrong'
  const wrongTiles = packedTilesError(gone.tiles)
  if (wrongTiles) return wrongTiles
  const zones = gone.zones.every((zone) => isId(zone?.zoneId) && zoneCellsError(zone.cells, ANY_MAP) === null)
  return zones ? null : 'a zone is wrong'
}

/** The same for the tiles of several layers, each named once. */
export function packedTilesError(tiles: unknown): string | null {
  if (!Array.isArray(tiles) || !tiles.every(isPacked) || hasTwice(tiles.map(({ layerId }) => layerId))) {
    return 'the tiles are wrong'
  }
  return tiles.reduce((sum, packed) => sum + tilesIn(packed), 0) > MOST_TILES ? 'there are too many tiles' : null
}

export function newGroundError({ fill, ground }: NewGround): string | null {
  if (fill !== undefined && !(isId(fill?.layerId) && isTile(fill.sprite))) return 'the new ground is no tile'
  if (ground === undefined) return null
  const isSound = isPacked(ground) && ground.layerId === fill?.layerId && tilesIn(ground) <= MOST_TILES
  return isSound ? null : 'the ground that goes on is wrong'
}

export function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

export function isTile(value: unknown): boolean {
  const { spriteSetId, spriteId } = (value ?? {}) as Record<string, unknown>
  return isId(spriteSetId) && Number.isInteger(spriteId) && (spriteId as number) >= 0
}

function hasTwice(ids: readonly string[]): boolean {
  return new Set(ids).size < ids.length
}

/** How many there are once unpacked. An empty pile counts too: its cells are walked over all the same. */
export function tilesIn({ stacks, runs }: PackedTiles): number {
  return runs.reduce((sum, [stack, , first, last]) => sum + (last - first + 1) * Math.max(1, stacks[stack].length), 0)
}

/** Every pile of tiles is one, and the runs come one after the other, so that they name no cell twice. */
function isPacked(value: PackedTiles | null): boolean {
  if (!isId(value?.layerId) || !Array.isArray(value.stacks) || !Array.isArray(value.runs)) return false
  if (!value.stacks.every((stack) => Array.isArray(stack) && stack.every(isTile))) return false
  let [row, column] = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY]
  for (const run of value.runs) {
    if (!Array.isArray(run) || run.length !== 4 || !run.every(Number.isInteger)) return false
    const [stack, y, first, last] = run as [number, number, number, number]
    if (!value.stacks[stack] || first > last || y < row || (y === row && first <= column)) return false
    if (!isInBounds(ANY_MAP, first, y) || !isInBounds(ANY_MAP, last, y)) return false
    row = y
    column = last
  }
  return true
}
