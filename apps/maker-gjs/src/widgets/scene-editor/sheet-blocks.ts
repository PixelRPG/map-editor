import type Gdk from '@girs/gdk-4.0'
import Graphene from '@girs/graphene-1.0'
import Gtk from '@girs/gtk-4.0'
import { makeTileStamp, type TileNumbers, type TileStamp } from '@pixelrpg/engine'
import { indicesOfSpan, picturesIn, pieceAt, readSheetAlpha, type SheetGrid, type SheetSpan } from '@pixelrpg/gjs'
import { blockBrushKey, spanOfBrushKey, tileBrushKey } from '../../services/brush-keys.ts'
import { swatchOf } from './held-pieces.ts'

/** The longer side of a tile in the drawing the swatch is made from. */
const TILE_PX = 16

/** The blocks of the loaded tileset, by their brush key: those somebody dragged out, and the pictures of several tiles. */
export class SheetBlocks {
  private readonly pictures = new Map<string, Gdk.Paintable | null>()

  constructor(
    private readonly grid: SheetGrid,
    private readonly tiles: ReadonlyArray<{ readonly paintable?: Gdk.Paintable | null }>,
    private readonly pieces: readonly SheetSpan[] = [],
    private readonly texture: Gdk.Texture | null = null,
  ) {}

  /** The brushes for the first `count` pictures of the sheet: a tree of several tiles is one of them, whole; an empty tile is none. */
  firstPictures(count: number): string[] {
    const alpha = this.texture && readSheetAlpha(this.texture, this.grid)
    const all = [...this.tiles.keys()]
    const drawn = all.filter((index) => !alpha?.isBlank(index))
    // Of a sheet with nothing on it yet a tile goes into the hand all the same.
    const firsts = picturesIn(this.grid, this.pieces, new Set(drawn.length > 0 ? drawn : all))
    return firsts.slice(0, count).map((index) => {
      const piece = pieceAt(this.grid, this.pieces, index)
      return piece ? blockBrushKey(piece) : tileBrushKey(index)
    })
  }

  /** Where the block of `key` lies on this sheet, `null` when it is none or the sheet is smaller now. */
  spanOf(key: string): SheetSpan | null {
    const span = spanOfBrushKey(key)
    if (!span) return null
    const { columns, rows } = this.grid
    return span.col + span.columns <= columns && span.row + span.rows <= rows ? span : null
  }

  /** The brush that lays the block of `key` on a map where the sheet has these `numbers`. */
  stampOf(key: string, numbers: TileNumbers): TileStamp | null {
    const span = this.spanOf(key)
    if (!span) return null
    const ids = indicesOfSpan(this.grid, span).map((index) => (this.tiles[index] ? numbers.toMap(index) : -1))
    return makeTileStamp(ids, span.columns)
  }

  /** All of the block, as a swatch shows it. */
  pictureOf(key: string): Gdk.Paintable | null {
    const known = this.pictures.get(key)
    if (known !== undefined) return known
    const span = this.spanOf(key)
    const picture = span && this.draw(span)
    this.pictures.set(key, picture)
    return picture
  }

  private draw(span: SheetSpan): Gdk.Paintable | null {
    const { tileWidth, tileHeight } = this.grid
    const scale = TILE_PX / Math.max(tileWidth, tileHeight)
    const [width, height] = [tileWidth * scale, tileHeight * scale]
    const side = Math.max(span.columns * width, span.rows * height)
    const [left, top] = [(side - span.columns * width) / 2, (side - span.rows * height) / 2]
    const snapshot = new Gtk.Snapshot()
    indicesOfSpan(this.grid, span).forEach((index, at) => {
      const x = left + (at % span.columns) * width
      const y = top + Math.floor(at / span.columns) * height
      snapshot.save()
      snapshot.translate(new Graphene.Point({ x, y }))
      this.tiles[index]?.paintable?.snapshot(snapshot, width, height)
      snapshot.restore()
    })
    const node = snapshot.to_node()
    return node ? swatchOf(node, side) : null
  }
}
