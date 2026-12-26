import { resolveTerrainTile, TERRAIN_MASK_FULL, terrainMaskAt } from '../resource/terrain.ts'
import type { MapData, TerrainData } from '../types/data/index.ts'
import { isInBounds, type MapBounds, mapBottom, mapLeft, mapRight, mapTop } from './map-bounds.ts'
import { type MapFill, type PackedTiles, packStacks } from './map-cut.ts'
import { copyTileSprite, shadowCoordKey, type TileSprite } from './map-editor-shadow.service.ts'
import { layerById } from './map-lookup.ts'
import type { TerrainCatalog } from './terrain-catalog.ts'

type Stack = readonly TileSprite[]

/**
 * The ground of the cells that `map` gets with the edges `to`, where it is not
 * just `fill`: what lies at the edge goes on, water beside water and a path as
 * a path, with the border tiles the ground brush would lay.
 *
 * The tiles at the old edge stay as they are. The brush takes what is outside
 * of a map for the same ground already, so they are right for what comes.
 */
export function continuedGround(
  map: MapData,
  fill: MapFill,
  to: MapBounds,
  catalog: Pick<TerrainCatalog, 'terrainOfSprite'>,
): PackedTiles | null {
  const isFill = (tile: TileSprite) =>
    tile.spriteSetId === fill.sprite.spriteSetId && tile.spriteId === fill.sprite.spriteId
  const terrainOf = (tile: TileSprite) => catalog.terrainOfSprite(tile.spriteSetId, tile.spriteId)
  const ground = groundCells(map, fill.layerId, (tile) => isFill(tile) || terrainOf(tile) !== undefined)
  const continued = (x: number, y: number): Stack => {
    const at = isInBounds(map, x, y) ? shadowCoordKey(x, y) : nearestKnown(map, x, y, ground)
    return (at !== null && ground.get(at)) || []
  }
  const goesOnAs = (tile: TileSprite, x: number, y: number): TileSprite => {
    const terrain = terrainOf(tile)
    if (!terrain) return copyTileSprite(tile)
    // A bridge or a wall at the old edge is no reason for a shore.
    const joins = (nx: number, ny: number) =>
      (isInBounds(map, nx, ny) && !ground.has(shadowCoordKey(nx, ny))) ||
      continued(nx, ny).some((other) => terrainOf(other) === terrain)
    const mask = terrainMaskAt(x, y, joins, to)
    const spriteId = resolveTerrainTile(terrain, mask)
    // Plain water comes in kinds: the one that lies there goes on.
    const isPlain = mask === TERRAIN_MASK_FULL && isPlainTile(terrain, tile.spriteId)
    return spriteId === null || isPlain ? copyTileSprite(tile) : { ...copyTileSprite(tile), spriteId }
  }

  const cells = new Map<string, TileSprite[]>()
  for (let y = mapTop(to); y < mapBottom(to); y++) {
    for (let x = mapLeft(to); x < mapRight(to); x++) {
      if (isInBounds(map, x, y)) continue
      const stack = continued(x, y).map((tile) => goesOnAs(tile, x, y))
      if (stack.length > 1 || stack.some((tile) => !isFill(tile))) cells.set(shadowCoordKey(x, y), stack)
    }
  }
  return cells.size > 0 ? packStacks(fill.layerId, cells) : null
}

/** What is ground on the cells of a layer. A wall or a bridge is none: nobody wants a second one beside it. */
function groundCells(
  map: MapData,
  layerId: string,
  isGround: (tile: TileSprite) => boolean,
): Map<string, TileSprite[]> {
  const cells = new Map<string, TileSprite[]>()
  for (const tile of layerById(map, layerId)?.sprites ?? []) {
    if (!isGround(tile)) continue
    const key = shadowCoordKey(tile.x, tile.y)
    const stack = cells.get(key)
    if (stack) stack.push(tile)
    else cells.set(key, [tile])
  }
  return cells
}

/** The cell at the edge that goes on here, else the next one along that edge whose ground is known. */
function nearestKnown(map: MapBounds, x: number, y: number, ground: ReadonlyMap<string, Stack>): string | null {
  const [left, top, right, bottom] = [mapLeft(map), mapTop(map), mapRight(map) - 1, mapBottom(map) - 1]
  const [edgeX, edgeY] = [Math.min(Math.max(x, left), right), Math.min(Math.max(y, top), bottom)]
  const alongY = x !== edgeX
  const length = alongY ? map.rows : map.columns
  for (let step = 0; step < length; step++) {
    for (const way of step === 0 ? [0] : [-step, step]) {
      const key = alongY ? shadowCoordKey(edgeX, edgeY + way) : shadowCoordKey(edgeX + way, edgeY)
      if (ground.has(key)) return key
    }
  }
  return null
}

function isPlainTile(terrain: TerrainData, spriteId: number): boolean {
  return spriteId === terrain.tiles[String(TERRAIN_MASK_FULL)] || (terrain.members ?? []).includes(spriteId)
}
