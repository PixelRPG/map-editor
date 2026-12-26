import type { SheetPiece, SpriteSetData } from '../types/data/SpriteSetData.ts'

/** What a sheet says about its pictures of more than one tile. */
type SheetOf = Pick<SpriteSetData, 'columns' | 'pieces'>

/** Where a tile is in its picture. */
export interface CellOfPiece {
  readonly piece: SheetPiece
  /** Its place in the picture, counted from the top left. */
  readonly x: number
  readonly y: number
}

/** By the list itself: whoever changes the pictures of a sheet makes a new one. */
const cells = new WeakMap<readonly SheetPiece[], ReadonlyMap<string, CellOfPiece>>()

function cellsOf(pieces: readonly SheetPiece[]): ReadonlyMap<string, CellOfPiece> {
  let found = cells.get(pieces)
  if (!found) {
    const all = new Map<string, CellOfPiece>()
    for (const piece of pieces) {
      for (let y = 0; y < piece.rows; y++) {
        for (let x = 0; x < piece.columns; x++) {
          const key = `${piece.col + x},${piece.row + y}`
          if (!all.has(key)) all.set(key, { piece, x, y })
        }
      }
    }
    cells.set(pieces, all)
    found = all
  }
  return found
}

/** The picture the tile `spriteId` is a part of, `null` for a tile by itself. */
export function pieceOfSprite(sheet: SheetOf | null | undefined, spriteId: number): CellOfPiece | null {
  if (!sheet?.pieces?.length || spriteId < 0) return null
  const [col, row] = [spriteId % sheet.columns, Math.floor(spriteId / sheet.columns)]
  return cellsOf(sheet.pieces).get(`${col},${row}`) ?? null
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
