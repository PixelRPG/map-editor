import { isLayerDataVisible, type MapData, mapPixelRect } from '@pixelrpg/engine'

import { foldStamp, isTileEdge, type Raster, type SheetSprite, type SheetSprites } from './map-pieces.sheet.ts'

/**
 * The picture of a map in square pieces, in its own size (level 0) and in halves of it (level 1, 2, …). Pure
 * pixels: it needs neither GTK nor a renderer, and a piece takes a few milliseconds on one core.
 *
 * Tiles are kept by the piece of level 0 they lie on, their *cell*. Each cell has a stamp of what is on it, and a
 * piece the stamp of its cells: after an edit only the pieces with another stamp are to be painted again.
 */

/** Pixels along the edge of a piece, or a little less so that it holds whole tiles. */
export const PIECE_EDGE = 256
/** The coarsest level is the first at which the longer side of the map is no longer than this. */
const COARSE_EDGE = 256
/** Tiles that are gathered between two chances to pause. */
const TILES_PER_STEP = 1000
/** Tiles that are painted between two chances to pause: a cell can have any number of them on top of each other. */
const TILES_PER_PAINT = 512
/** Tiles, and pixels, along the edge of a map: sixteen times what the editor makes. */
const MAX_SIDE = 8192
const MAX_PIXELS = MAX_SIDE * 16
/** The coarsest level is at most so many levels finer than the one at which the whole map is one piece. */
const MAX_FINER = 2
const CELL_ROW = 256
const CELL_TILES = CELL_ROW * CELL_ROW

/** One piece: its level, and which one from the upper left. */
export interface PieceSlot {
  readonly level: number
  readonly column: number
  readonly row: number
}

/** A part of a map in game pixels. */
export interface MapPart {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

/** The level for a picture of `scale` screen pixels per game pixel: the coarsest that is still as fine as the screen. */
export function levelFor(scale: number, coarsest: number): number {
  return Math.max(0, Math.min(coarsest, Math.floor(Math.log2(1 / scale) + 1e-6)))
}

/** The tiles of one cell: which sprite, and where in the cell. */
interface Cell {
  /** `sprite * CELL_TILES + row * CELL_ROW + column`, in the order they are drawn. */
  readonly tiles: number[]
  stamp: number
}

export class MapPieces {
  readonly width: number
  readonly height: number
  /** The level that is always kept: the whole map in a few pieces. */
  readonly coarsest: number
  private readonly tileWidth: number
  private readonly tileHeight: number
  /** Tiles along the edges of a cell. */
  private readonly across: number
  private readonly down: number
  private readonly cellColumns: number
  private readonly cellRows: number
  private readonly cells = new Map<number, Cell>()
  private readonly sprites: SheetSprite[] = []
  private readonly stamps = new Map<string, number>()

  private constructor(
    readonly mapId: string,
    { columns, rows, tileWidth, tileHeight }: MapData,
    private readonly ground: number,
  ) {
    this.width = columns * tileWidth
    this.height = rows * tileHeight
    this.tileWidth = tileWidth
    this.tileHeight = tileHeight
    this.across = Math.max(1, Math.min(CELL_ROW, Math.floor(PIECE_EDGE / tileWidth)))
    this.down = Math.max(1, Math.min(CELL_ROW, Math.floor(PIECE_EDGE / tileHeight)))
    this.cellColumns = Math.ceil(columns / this.across)
    this.cellRows = Math.ceil(rows / this.down)
    // Below a pixel a tile would be left out or not, by chance. A map of thousands of tiles has to live with that.
    const smallestTile = Math.floor(Math.log2(Math.max(1, Math.min(tileWidth, tileHeight))))
    const wholeMap = Math.ceil(Math.log2(Math.max(1, Math.max(this.width, this.height) / COARSE_EDGE)))
    this.coarsest = Math.max(Math.min(smallestTile, wholeMap), wholeMap - MAX_FINER)
  }

  /**
   * Gather the tiles of `map`. `ground` is the colour behind them, as in {@link SheetPixels}. It yields where one may
   * pause, and throws for a map of an impossible size.
   */
  static *of(map: MapData, sheets: ReadonlyMap<string, SheetSprites>, ground: number): Generator<void, MapPieces> {
    const isSide = (tiles: number, edge: number) =>
      isTileEdge(edge) && Number.isInteger(tiles) && tiles > 0 && tiles <= MAX_SIDE && tiles * edge <= MAX_PIXELS
    if (!isSide(map.columns, map.tileWidth) || !isSide(map.rows, map.tileHeight)) {
      throw new RangeError(`Map ${map.id} is too large for a picture: ${map.columns} × ${map.rows}`)
    }
    const pieces = new MapPieces(map.id, map, ground)
    const { left, top } = mapPixelRect(map)
    const [firstColumn, firstRow] = [left / map.tileWidth, top / map.tileHeight]
    const numbers = new Map<SheetSprite, number>()
    let gathered = 0
    for (const layer of map.layers ?? []) {
      if (!isLayerDataVisible(layer) || !layer.sprites) continue
      for (const { x, y, spriteSetId, spriteId } of layer.sprites) {
        if (++gathered % TILES_PER_STEP === 0) yield
        const [column, row] = [x - firstColumn, y - firstRow]
        const sprite = sheets.get(spriteSetId)?.get(spriteId)
        if (!sprite || column < 0 || row < 0 || column >= map.columns || row >= map.rows) continue
        let number = numbers.get(sprite)
        if (number === undefined) {
          number = pieces.sprites.push(sprite) - 1
          numbers.set(sprite, number)
        }
        pieces.put(sprite, number, column, row)
      }
    }
    return pieces
  }

  private put(sprite: SheetSprite, number: number, column: number, row: number): void {
    const key = Math.floor(row / this.down) * this.cellColumns + Math.floor(column / this.across)
    let cell = this.cells.get(key)
    if (!cell) {
      cell = { tiles: [], stamp: 0 }
      this.cells.set(key, cell)
    }
    const place = (row % this.down) * CELL_ROW + (column % this.across)
    cell.tiles.push(number * CELL_TILES + place)
    cell.stamp = foldStamp(foldStamp(cell.stamp, sprite.stamp), place)
  }

  /** Game pixels along the edges of a piece. */
  private reach(level: number): { w: number; h: number } {
    return { w: this.across * this.tileWidth * 2 ** level, h: this.down * this.tileHeight * 2 ** level }
  }

  /** The part of the map that is on a piece. */
  partOf({ level, column, row }: PieceSlot): MapPart {
    const { w, h } = this.reach(level)
    const [x, y] = [column * w, row * h]
    return { x, y, w: Math.min(w, this.width - x), h: Math.min(h, this.height - y) }
  }

  /** The pieces of a level that show something of `part`, row by row. */
  slotsIn(level: number, part: MapPart): PieceSlot[] {
    const { w, h } = this.reach(level)
    const slots: PieceSlot[] = []
    const [right, bottom] = [Math.min(this.width, part.x + part.w), Math.min(this.height, part.y + part.h)]
    for (let row = Math.max(0, Math.floor(part.y / h)); row * h < bottom; row++) {
      for (let column = Math.max(0, Math.floor(part.x / w)); column * w < right; column++)
        slots.push({ level, column, row })
    }
    return slots
  }

  /** Names a piece and what is on it: two with the same key look the same. */
  keyOf(slot: PieceSlot): string {
    const name = `${this.mapId}:${slot.level}:${slot.column}:${slot.row}`
    let stamp = this.stamps.get(name)
    if (stamp === undefined) {
      stamp = this.stampOf(slot)
      this.stamps.set(name, stamp)
    }
    return `${name}:${stamp}`
  }

  private stampOf(slot: PieceSlot): number {
    const { w, h } = this.partOf(slot)
    let stamp = [w, h, this.tileWidth, this.tileHeight, this.ground].reduce(foldStamp, 0)
    for (const cell of this.cellsOf(slot)) stamp = foldStamp(stamp, cell?.cell.stamp ?? 0)
    return stamp
  }

  /** The cells of a piece with their place in it, `null` for one without tiles. */
  private *cellsOf({ level, column, row }: PieceSlot): Generator<{ cell: Cell; x: number; y: number } | null> {
    const edge = 1 << level
    const right = Math.min(edge, this.cellColumns - column * edge)
    const bottom = Math.min(edge, this.cellRows - row * edge)
    for (let y = 0; y < bottom; y++) {
      for (let x = 0; x < right; x++) {
        const cell = this.cells.get((row * edge + y) * this.cellColumns + column * edge + x)
        yield cell ? { cell, x, y } : null
      }
    }
  }

  /** Paint one piece. It yields after each cell, and within a crowded one. */
  *paint(slot: PieceSlot): Generator<void, Raster> {
    const { level } = slot
    const part = this.partOf(slot)
    const width = Math.max(1, Math.round(part.w / (1 << level)))
    const height = Math.max(1, Math.round(part.h / (1 << level)))
    const pixels = new Uint32Array(width * height)
    if (this.ground) pixels.fill(this.ground)
    const out = { pixels, width, height }
    for (const found of this.cellsOf(slot)) {
      const tiles = found?.cell.tiles ?? []
      const [firstColumn, firstRow] = [(found?.x ?? 0) * this.across, (found?.y ?? 0) * this.down]
      for (const [i, tile] of tiles.entries()) {
        if (i > 0 && i % TILES_PER_PAINT === 0) yield
        const place = tile % CELL_TILES
        const column = firstColumn + (place % CELL_ROW)
        const row = firstRow + Math.floor(place / CELL_ROW)
        this.lay(out, this.sprites[Math.floor(tile / CELL_TILES)].at(level), level, column, row)
      }
      yield
    }
    return { ...out, isOpaque: pixels.every((pixel) => pixel >>> 24 === 255) }
  }

  /** Lay a sprite on the tile `column`, `row` of a piece. Neighbours share their edge also where a tile is no whole number of pixels. */
  private lay(out: Omit<Raster, 'isOpaque'>, sprite: Raster, level: number, column: number, row: number): void {
    const size = 1 << level
    const left = Math.round((column * this.tileWidth) / size)
    const top = Math.round((row * this.tileHeight) / size)
    const width = Math.round(((column + 1) * this.tileWidth) / size) - left
    const height = Math.round(((row + 1) * this.tileHeight) / size) - top
    const fits = sprite.width === width && sprite.height === height
    const [right, bottom] = [Math.min(width, out.width - left), Math.min(height, out.height - top)]
    for (let y = 0; y < bottom; y++) {
      const from = (fits ? y : Math.floor((y * sprite.height) / height)) * sprite.width
      const to = (top + y) * out.width + left
      for (let x = 0; x < right; x++) {
        const pixel = sprite.pixels[from + (fits ? x : Math.floor((x * sprite.width) / width))]
        out.pixels[to + x] = sprite.isOpaque ? pixel : over(out.pixels[to + x], pixel)
      }
    }
  }
}

/** `above` drawn over `below`, both with their colours multiplied by alpha. */
function over(below: number, above: number): number {
  const alpha = above >>> 24
  if (alpha === 255 || below === 0) return above
  if (alpha === 0) return below
  const rest = 255 - alpha
  let pixel = 0
  for (let shift = 0; shift < 32; shift += 8) {
    const part = ((above >>> shift) & 255) + Math.floor((((below >>> shift) & 255) * rest + 127) / 255)
    pixel |= Math.min(255, part) << shift
  }
  return pixel >>> 0
}
