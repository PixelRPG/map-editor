/**
 * A map as large as a whole world somebody has built for months, made by
 * program so that no such file has to be kept: 176 × 148 cells, about 16,000
 * tiles of ground in thousands of patches, a pond with an island, an empty margin that
 * winds along the edge, and a second layer with a few thousand tiles. The same on every run.
 */

import type { MapData, SpriteDataMap as TileSprite } from '../types/data/index.ts'

const COLUMNS = 176
const ROWS = 148
/** Of the sheet `forest`, whose first tile has the number 1. */
export const SAND_SPRITE = 257
/** Of the sheet `water`, whose first tile has the number 1025. */
export const DEEP_WATER_SPRITE = 24
const GRASSES = [0, 1, 2, 3, 32, 33]
const LEAVES = [26, 27, 58]

export const POND = { x: 83, y: 39, width: 13, height: 14 }
export const ISLAND = { x: 88, y: 45 }
/** One cell of sand with grass all around it. */
export const LONELY_SAND = { x: 60, y: 60 }
/** In the empty margin. */
export const EMPTY = { x: 2, y: 30 }

/** The same whole number below `below` for the same cell, on every run. */
function scatter(below: number, x: number, y: number, salt: number): number {
  let hash = Math.imul((x + 1) * 73856093, 1) ^ Math.imul((y + 1) * 19349663, 1) ^ Math.imul(salt, 83492791)
  hash = Math.imul(hash ^ (hash >>> 16), 2246822507)
  hash = Math.imul(hash ^ (hash >>> 13), 3266489909)
  return ((hash ^ (hash >>> 16)) >>> 0) % below
}

/** Whether the world goes that far: an egg with a coast that is not smooth. */
function isLand(x: number, y: number): boolean {
  const across = (x + 0.5 - COLUMNS / 2) / (COLUMNS / 2 - 6)
  const down = (y + 0.5 - ROWS / 2) / (ROWS / 2 - 6)
  return across ** 2 + down ** 2 < 0.92 + scatter(8, x >> 2, y >> 2, 1) / 100
}

function isPond(x: number, y: number): boolean {
  if (x < POND.x || y < POND.y || x >= POND.x + POND.width || y >= POND.y + POND.height) return false
  const isCorner = (x === POND.x || x === POND.x + POND.width - 1) && (y === POND.y || y === POND.y + POND.height - 1)
  const isIsland = Math.abs(x - ISLAND.x) <= 1 && Math.abs(y - ISLAND.y) <= 1
  return !isCorner && !isIsland
}

function groundAt(x: number, y: number): Pick<TileSprite, 'spriteSetId' | 'spriteId'> {
  if (isPond(x, y)) return { spriteSetId: 'water', spriteId: DEEP_WATER_SPRITE }
  const far = Math.max(Math.abs(x - LONELY_SAND.x), Math.abs(y - LONELY_SAND.y))
  // Paths of sand, and patches of two by two cells in which the grass is not always the same.
  const isSand = far === 0 || (far > 1 && (scatter(9, x >> 3, y >> 3, 2) === 0 || scatter(40, x, y, 3) === 0))
  return { spriteSetId: 'forest', spriteId: isSand ? SAND_SPRITE : GRASSES[scatter(GRASSES.length, x >> 1, y >> 1, 4)] }
}

/** Two layers of a large map, on the sheets `forest` (32 × 32 tiles) and `water` (6 × 5). */
export function largeMap(): MapData {
  const ground: TileSprite[] = []
  const overlay: TileSprite[] = []
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLUMNS; x++) {
      if (!isLand(x, y)) continue
      ground.push({ x, y, ...groundAt(x, y) })
      const isWood = scatter(4, x >> 1, y >> 1, 5) === 0 && !isPond(x, y)
      if (isWood) overlay.push({ x, y, spriteSetId: 'forest', spriteId: LEAVES[scatter(LEAVES.length, x, y, 6)] })
    }
  }
  return {
    id: 'large',
    name: 'Large map',
    version: '1.0.0',
    columns: COLUMNS,
    rows: ROWS,
    tileWidth: 16,
    tileHeight: 16,
    spriteSets: [
      { id: 'forest', path: '../spritesets/forest.json', type: 'spriteset', firstGid: 1 },
      { id: 'water', path: '../spritesets/water.json', type: 'spriteset', firstGid: 1025 },
    ],
    layers: [
      { id: 'layer_ground', name: 'Ground', type: 'tile', visible: true, plane: 'ground', sprites: ground },
      { id: 'layer_overlay', name: 'Above', type: 'tile', visible: true, plane: 'overlay', sprites: overlay },
    ],
  } as unknown as MapData
}
