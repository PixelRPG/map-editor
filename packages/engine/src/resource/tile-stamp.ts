/**
 * The armed tile brush as a rectangular BLOCK of tiles — what a drag
 * across the palette sheet picks (REDESIGN §5.3: "a drag picks a
 * rectangle that becomes a stamp brush").
 *
 * A single tile is the 1×1 case, deliberately: the editor has ONE
 * armed-brush shape instead of a tile id and a stamp living side by
 * side, so no mutating path has to choose which of the two to read
 * (the repo's anti-parallel-state rule). `ActiveTileComponent` stores
 * exactly this, and `EditorSession.activeTile` is a lens on its
 * anchor.
 *
 * Pure arithmetic over plain data — no Excalibur, no scene — so the
 * cells a stamp would write are unit-testable without a map.
 */

import { isInBounds, type MapBounds } from '../services/map-bounds.ts'
import type { TileSprite } from '../services/map-editor-shadow.service.ts'
import type { LayerPlane } from '../types/data/LayerData.ts'
import type { ObjectPlacement } from '../types/data/index.ts'
import type { BuildingInHand } from './building.ts'

/**
 * A piece taken from a map, all its layers with it. It names tiles by their
 * sheet and not by a global id, so it means the same on every map.
 */
export interface MapPiece {
  /** The map it was taken from: there every layer gets its own part back. */
  readonly mapId: string
  /** From the lowest to the highest. */
  readonly layers: readonly PieceLayer[]
  /** The signs, doors and people that stand in it. */
  readonly things?: readonly PieceThing[]
}

/** A thing in a piece, as it stood on its map. */
export interface PieceThing {
  readonly layerId: string
  readonly plane: LayerPlane
  /** See {@link PieceLayer.level}. */
  readonly level: number
  /** Its cell, counted from the top left of the piece. */
  readonly x: number
  readonly y: number
  readonly placement: ObjectPlacement
}

/** What a piece has of one layer. */
export interface PieceLayer {
  readonly layerId: string
  readonly plane: LayerPlane
  /** The how-many-eth layer of its plane this was, counted from below. */
  readonly level: number
  /** Row-major, `columns * rows` long. An empty cell changes nothing where it is laid. */
  readonly cells: readonly (readonly TileSprite[])[]
}

/** A rectangular block of tiles, armed as one brush. */
export interface TileStamp {
  /** Tiles across; always `>= 1`. */
  readonly columns: number
  /** Tiles down; always `>= 1`. */
  readonly rows: number
  /**
   * Global tile ids (sprite-set local index + `firstGid`), row-major,
   * exactly `columns * rows` long.
   *
   * An id `<= 0` is a cell the stamp SKIPS rather than one it erases:
   * a stamp lays tiles down, and leaving a hole is the only sensible
   * reading of "no tile here" for a brush that covers many cells at
   * once. A sheet drag never produces one (every cell of a tileset
   * rectangle is a real tile), but the picker is not the only possible
   * source of a stamp.
   */
  readonly spriteIds: readonly number[]
  /**
   * Set when the block was taken from a map: what the pencil then lays.
   * {@link spriteIds} is the same block seen from above, for whoever shows or
   * uses one tile of it; on a map without a sheet of the piece its tiles are 0.
   */
  readonly piece?: MapPiece
  /** Set while the piece is a building: dragging over the map makes it bigger. */
  readonly building?: BuildingInHand
}

/** A stamp that was taken from a map. */
export type PieceStamp = TileStamp & { readonly piece: MapPiece }

export function isPieceStamp(stamp: TileStamp | null | undefined): stamp is PieceStamp {
  return stamp?.piece !== undefined
}

/** Whether the bucket lays `stamp` over and over, and not one tile. */
export function isPattern(stamp: TileStamp): boolean {
  return isPieceStamp(stamp) || !isSingleTileStamp(stamp)
}

/** One tile a stamp writes, in map coordinates. */
export interface TileStampCell {
  readonly tileX: number
  readonly tileY: number
  /** Global tile id; always `> 0` (skipped cells are never emitted). */
  readonly spriteId: number
}

/** The map extent a stamp is clipped to. */
export type TileStampBounds = MapBounds

/** The 1×1 stamp for one tile — the shape every single-tile pick takes. */
export function singleTileStamp(spriteId: number): TileStamp {
  return { columns: 1, rows: 1, spriteIds: [spriteId] }
}

/**
 * A stamp from a row-major run of ids, or `null` when the run cannot
 * be a rectangle: no columns, no ids, or a length that is not a whole
 * number of rows. Rejecting rather than padding keeps a caller's
 * off-by-one from silently arming a brush with a torn last row.
 */
export function makeTileStamp(spriteIds: readonly number[], columns: number): TileStamp | null {
  if (!Number.isInteger(columns) || columns < 1) return null
  if (spriteIds.length === 0 || spriteIds.length % columns !== 0) return null
  return { columns, rows: spriteIds.length / columns, spriteIds: [...spriteIds] }
}

/**
 * The stamp's top-left tile id, or `null` when it has none.
 *
 * This is what every surface that can only show ONE tile reads — the
 * context chip's swatch, the recent-tiles strip. The
 * anchor rather than "the first non-empty cell" so the answer is
 * stable while a stamp is being re-picked.
 */
export function stampAnchorId(stamp: TileStamp): number | null {
  const id = stamp.spriteIds[0]
  return id === undefined || id <= 0 ? null : id
}

/** Whether the stamp covers exactly one cell (the pencil's classic case). */
export function isSingleTileStamp(stamp: TileStamp): boolean {
  return stamp.columns === 1 && stamp.rows === 1
}

/**
 * Which tile of `stamp` lies at `cell` when the stamp repeats over and over,
 * once with its top left at `origin`: an index into {@link TileStamp.spriteIds}.
 */
export function patternIndex(
  { columns, rows }: Pick<TileStamp, 'columns' | 'rows'>,
  origin: { readonly x: number; readonly y: number },
  cell: { readonly x: number; readonly y: number },
): number {
  const wrap = (offset: number, size: number) => ((offset % size) + size) % size
  return wrap(cell.y - origin.y, rows) * columns + wrap(cell.x - origin.x, columns)
}

/**
 * The cells laying `stamp` with its top-left at `origin` would write:
 * row-major, skipping ids `<= 0`, and — when `bounds` is given —
 * dropping every cell that falls off the map.
 *
 * Top-left anchoring (rather than centring) is what makes a stamp
 * predictable next to the pencil: the hovered tile is the one the
 * stamp's first tile lands on, for a 1×1 brush and a 4×3 brush alike.
 *
 * Clipping rather than refusing: a stamp placed at the map's edge
 * writes the part that fits. Refusing would make the last row of a map
 * unpaintable with anything but a 1×1 brush.
 */
export function stampCellsAt(
  stamp: TileStamp,
  origin: { readonly x: number; readonly y: number },
  bounds?: TileStampBounds,
): TileStampCell[] {
  const cells: TileStampCell[] = []
  for (let row = 0; row < stamp.rows; row++) {
    for (let column = 0; column < stamp.columns; column++) {
      const spriteId = stamp.spriteIds[row * stamp.columns + column]
      if (spriteId === undefined || spriteId <= 0) continue
      const tileX = origin.x + column
      const tileY = origin.y + row
      if (bounds && !isInBounds(bounds, tileX, tileY)) continue
      cells.push({ tileX, tileY, spriteId })
    }
  }
  return cells
}
