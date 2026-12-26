import type { SheetPiece, SpriteSetData } from '../types/data/SpriteSetData.ts'
import { editedById, type OnOverruled } from '../utils/json-edit.ts'

/** What a sheet says about its pictures of more than one tile. */
type SheetOf = Pick<SpriteSetData, 'columns' | 'pieces'>

/** Where a tile is in its picture. */
export interface CellOfPiece {
  readonly piece: SheetPiece
  /** Its place in the picture, counted from the top left. */
  readonly x: number
  readonly y: number
}

/** Larger than any picture of tiles, and small enough to go over all of its cells. */
export const MAX_SHEET_PIECE_SIDE = 64

/** Whether `value` is a block of cells that can be one picture. It may come out of any file, or from a friend. */
export function isSheetPiece(value: unknown): value is SheetPiece {
  const { col, row, columns, rows, above = 0 } = (value ?? {}) as Partial<SheetPiece>
  const isFrom =
    (least: number, most = Number.MAX_SAFE_INTEGER) =>
    (count?: number) =>
      Number.isInteger(count) && Number(count) >= least && Number(count) <= most
  // Something has to stand on the ground.
  return (
    [col, row, above].every(isFrom(0)) && [columns, rows].every(isFrom(1, MAX_SHEET_PIECE_SIDE)) && above < Number(rows)
  )
}

/** By the list itself: whoever changes the pictures of a sheet makes a new one. Only cells somebody asked for. */
const cells = new WeakMap<readonly SheetPiece[], Map<string, CellOfPiece | null>>()

function cellAt(pieces: readonly SheetPiece[], col: number, row: number): CellOfPiece | null {
  const known = cells.get(pieces) ?? new Map<string, CellOfPiece | null>()
  cells.set(pieces, known)
  const key = `${col},${row}`
  let found = known.get(key)
  if (found === undefined) {
    const piece = pieces.find(
      (it) => col >= it.col && col < it.col + it.columns && row >= it.row && row < it.row + it.rows,
    )
    found = piece ? { piece, x: col - piece.col, y: row - piece.row } : null
    known.set(key, found)
  }
  return found
}

/** The picture the tile `spriteId` is a part of, `null` for a tile by itself. */
export function pieceOfSprite(sheet: SheetOf | null | undefined, spriteId: number): CellOfPiece | null {
  if (!sheet?.pieces?.length || spriteId < 0) return null
  const [col, row] = [spriteId % sheet.columns, Math.floor(spriteId / sheet.columns)]
  const found = cellAt(sheet.pieces, col, row)
  // A sheet that got narrower since: a picture over its edge would begin again on the left.
  return found && found.piece.col + found.piece.columns <= sheet.columns ? found : null
}

/** The tile at `x`, `y` of `piece`. */
export function spriteOfPiece({ columns }: SheetOf, piece: SheetPiece, x: number, y: number): number {
  return (piece.row + y) * columns + piece.col + x
}

/** Whether the tile is the upper part of a picture one walks behind, like the crown of a tree. */
export function isAboveHero(sheet: SheetOf | null | undefined, spriteId: number): boolean {
  const cell = pieceOfSprite(sheet, spriteId)
  return cell !== null && cell.y < (cell.piece.above ?? 0)
}

/** How much of a new picture is above the hero until somebody says so: the crown of a tree, half of a tower. */
export function usualAbove(rows: number): number {
  return Math.floor(rows / 2)
}

/** `pieces` with `piece` among them. A tile is a part of one picture, so those it lies on are none any more. */
export function withPiece(pieces: readonly SheetPiece[], { above, ...block }: SheetPiece): SheetPiece[] {
  const piece = above ? { ...block, above } : block
  return [...pieces.filter((other) => !overlaps(other, piece)), piece].sort(bySheet)
}

/** `pieces` without the ones that begin where `piece` does. */
export function withoutPiece(pieces: readonly SheetPiece[], piece: SheetPiece): SheetPiece[] {
  return pieces.filter((other) => idOf(other) !== idOf(piece))
}

/**
 * The pictures `now` with the edit `from` to `to` in them, like `editedById`: a
 * picture is known by where it begins. Where two people marked blocks that lie
 * on each other, the one further up stays, on both sides the same.
 */
export function editedPieces(
  now: readonly SheetPiece[],
  from: readonly SheetPiece[],
  to: readonly SheetPiece[],
  tell?: OnOverruled,
): SheetPiece[] {
  const named = (pieces: readonly SheetPiece[]) => pieces.map((piece) => ({ ...piece, id: idOf(piece) }))
  const all = editedById(named(now), named(from), named(to), tell).map(({ id: _id, ...piece }) => piece)
  return all.sort(bySheet).reduce<SheetPiece[]>((kept, piece) => {
    if (!kept.some((other) => overlaps(other, piece))) kept.push(piece)
    return kept
  }, [])
}

function idOf({ col, row }: SheetPiece): string {
  return `${col},${row}`
}

function bySheet(a: SheetPiece, b: SheetPiece): number {
  return a.row - b.row || a.col - b.col
}

function overlaps(a: SheetPiece, b: SheetPiece): boolean {
  const isBeside = a.col + a.columns <= b.col || b.col + b.columns <= a.col
  return !isBeside && a.row + a.rows > b.row && b.row + b.rows > a.row
}
