/**
 * Chunk indexing for the baked tile planes: which 16×16-tile block a
 * tile belongs to, and which blocks a world-space rectangle touches.
 *
 * Pure arithmetic with no Excalibur import, so the border cases
 * (maps that are not a multiple of the chunk size, rectangles hanging
 * off the map) are specced without an engine. Functions that return a
 * range write into a caller-owned `out` so the per-frame path
 * allocates nothing.
 */

import { boundsOf, isInBounds, type MapBounds, mapBottom, mapLeft, mapRight, mapTop } from './map-bounds.ts'

/** Tiles per chunk edge. 16 × 16 px tiles bake to a 256 × 256 px texture. */
export const CHUNK_TILES = 16

/**
 * Levels of detail: level `n` is baked at `1 / 2^n` resolution. Three
 * levels (1, 1/2, 1/4) cover the editor's zoom range down to 0.1 with at
 * most 2.5× minification of the coarsest level; a fourth would save 4 %
 * more memory and blur the 0.25–0.5 range for no gain.
 */
export const LOD_LEVELS = 3

/**
 * Level to draw at a given scale (screen pixels per world pixel).
 *
 * Zoom 1 and above is level 0, so integer zooms stay pixel-exact and
 * nothing changes for the editing zoom. Below 1 a level is chosen whose
 * texel density is at most the screen's: [0.5, 1) → 1/2, below 0.5 → 1/4.
 * The cutoffs are one octave apart, so a level is never magnified by
 * more than 2× (bilinear), and it is minified by at most 2.5× at the
 * editor's floor zoom. Clamped to `maxLevel`, the deepest level the tile
 * size divides evenly into.
 */
export function lodLevelForScale(scale: number, maxLevel: number): number {
  const level = scale >= 1 ? 0 : scale >= 0.5 ? 1 : 2
  return Math.min(level, maxLevel, LOD_LEVELS - 1)
}

/**
 * Device pixels per world pixel: the camera zoom times the pixel ratio. The
 * overlap has to be sized in these, not in logical pixels: at a ratio of 2 a
 * zoom of 7.5 is already a whole 15 device pixels per world pixel, and a
 * logical-pixel overlap would stretch every live tile by two device pixels.
 */
export function deviceScale(resolutionWidth: number, pixelRatio: number, worldWidth: number): number {
  if (!(worldWidth > 0) || !(pixelRatio > 0)) return 1
  return (resolutionWidth * pixelRatio) / worldWidth
}

/**
 * How far (world px) a live tile's quad grows past its cell on every side.
 *
 * A live tile is drawn on top of a chunk image that has a transparent hole
 * in its cell. At a fractional zoom the hole's edge and the tile quad's edge
 * land on different sub-pixel positions, so a pixel on the shared edge can be
 * only partly covered by the quad and show the backdrop through the hole: a
 * one-pixel line. Growing the quad by one screen pixel on each side covers it. At an
 * integer scale of 1 or more every edge sits on a device pixel already, so the
 * overlap is 0 and the output stays pixel-identical.
 */
export function liveTileOverlap(scale: number): number {
  if (!(scale > 0)) return 0
  if (scale >= 1 && Math.abs(scale - Math.round(scale)) < 1e-4) return 0
  return 1 / scale
}

/**
 * Box-filter a `w * f` by `h * f` block of RGBA pixels, starting at (`sx`,
 * `sy`) in a sheet `stride` pixels wide, down to `w` by `h` pixels in `out`.
 * Colour is averaged weighted by alpha, so a soft sprite edge keeps its own
 * colour instead of fringing towards black.
 */
export function boxDownscale(
  src: Uint8ClampedArray,
  stride: number,
  sx: number,
  sy: number,
  w: number,
  h: number,
  f: number,
  out: Uint8ClampedArray,
): void {
  const n = f * f
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let a = 0
      let r = 0
      let g = 0
      let b = 0
      for (let j = 0; j < f; j++) {
        let at = ((sy + y * f + j) * stride + sx + x * f) << 2
        for (let i = 0; i < f; i++, at += 4) {
          const alpha = src[at + 3]
          a += alpha
          r += src[at] * alpha
          g += src[at + 1] * alpha
          b += src[at + 2] * alpha
        }
      }
      if (a === 0) continue
      const o = (y * w + x) << 2
      out[o] = Math.round(r / a)
      out[o + 1] = Math.round(g / a)
      out[o + 2] = Math.round(b / a)
      out[o + 3] = Math.round(a / n)
    }
  }
}

/** Deepest level at which a tile still has a whole number of pixels per edge. */
export function maxLodLevel(tileWidth: number, tileHeight: number): number {
  let level = 0
  while (level < LOD_LEVELS - 1 && tileWidth % (2 << level) === 0 && tileHeight % (2 << level) === 0) level++
  return level
}

/** Chunk (0,0) begins at the top left of the map, wherever its {@link MapBounds.origin} is. */
export interface ChunkGrid extends MapBounds {
  chunkTiles: number
  chunkColumns: number
  chunkRows: number
}

/** Half-open chunk (or tile) rectangle: `x0 <= x < x1`. Empty when `x1 <= x0`. */
export interface IndexRange {
  x0: number
  y0: number
  x1: number
  y1: number
}

export function makeIndexRange(): IndexRange {
  return { x0: 0, y0: 0, x1: 0, y1: 0 }
}

export function makeChunkGrid(bounds: MapBounds, chunkTiles = CHUNK_TILES): ChunkGrid {
  const { columns, rows } = bounds
  return {
    ...boundsOf(bounds),
    chunkTiles,
    chunkColumns: Math.ceil(columns / chunkTiles),
    chunkRows: Math.ceil(rows / chunkTiles),
  }
}

export function chunkCount(grid: ChunkGrid): number {
  return grid.chunkColumns * grid.chunkRows
}

/** Flat chunk index of a tile, or `-1` when the tile is off the map. */
export function chunkIndexOfTile(grid: ChunkGrid, tileX: number, tileY: number): number {
  if (!isInBounds(grid, tileX, tileY)) return -1
  const chunkX = Math.floor((tileX - mapLeft(grid)) / grid.chunkTiles)
  return Math.floor((tileY - mapTop(grid)) / grid.chunkTiles) * grid.chunkColumns + chunkX
}

/** Tiles of one chunk, clamped to the map (the last chunk may be partial). */
export function tileRangeOfChunk(grid: ChunkGrid, chunkX: number, chunkY: number, out: IndexRange): IndexRange {
  out.x0 = mapLeft(grid) + chunkX * grid.chunkTiles
  out.y0 = mapTop(grid) + chunkY * grid.chunkTiles
  out.x1 = Math.min(out.x0 + grid.chunkTiles, mapRight(grid))
  out.y1 = Math.min(out.y0 + grid.chunkTiles, mapBottom(grid))
  return out
}

/**
 * Chunks touched by a rectangle given in map-local pixels (the position of
 * the tile map already subtracted, cell (0,0) at 0), clamped to the map. A
 * rectangle wholly off the map, or with no area, yields an empty range.
 */
export function chunkRangeOfRect(
  grid: ChunkGrid,
  tileWidth: number,
  tileHeight: number,
  left: number,
  top: number,
  right: number,
  bottom: number,
  out: IndexRange,
): IndexRange {
  const chunkW = grid.chunkTiles * tileWidth
  const chunkH = grid.chunkTiles * tileHeight
  const x = mapLeft(grid) * tileWidth
  const y = mapTop(grid) * tileHeight
  out.x0 = Math.max(0, Math.floor((left - x) / chunkW))
  out.y0 = Math.max(0, Math.floor((top - y) / chunkH))
  // `right` / `bottom` are exclusive edges: a rect ending exactly on a
  // chunk border does not touch the next chunk.
  out.x1 = Math.min(grid.chunkColumns, Math.ceil((right - x) / chunkW))
  out.y1 = Math.min(grid.chunkRows, Math.ceil((bottom - y) / chunkH))
  if (right <= left || bottom <= top || out.x1 <= out.x0 || out.y1 <= out.y0) {
    out.x1 = out.x0
    out.y1 = out.y0
  }
  return out
}
