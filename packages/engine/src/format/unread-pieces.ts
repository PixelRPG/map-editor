import { isSheetPiece } from '../resource/sheet-piece.ts'
import type { SheetPiece, SpriteSetData } from '../types/data/SpriteSetData.ts'

/** What a sheet says is one picture, and what this build cannot read as one. */
export interface UnreadPiece {
  /** Where it stood in the list. */
  readonly index: number
  /** The tile it begins with, `null` when it does not say so. */
  readonly at: { readonly col: number; readonly row: number } | null
  readonly piece: unknown
}

/** Under a symbol: a copy for a friend or for a comparison does not have them. */
const UNREAD = Symbol('unread pieces')

type Holder = { [UNREAD]?: readonly UnreadPiece[] }

/** What {@link setUnreadPiecesAside} took out of `sheet`, apart from those whose tile is a part of another picture by now. */
export function unreadPiecesOf(sheet: SpriteSetData | null | undefined): readonly UnreadPiece[] {
  const unread = (sheet as Holder | null | undefined)?.[UNREAD] ?? []
  return unread.filter(({ at }) => !at || !sheet?.pieces?.some((piece) => isIn(piece, at)))
}

/**
 * Take the pieces this build cannot read out of `sheet`, in place, so that the
 * rest of it opens. They stay with it: {@link withUnreadPieces} puts them back
 * when the sheet is written. Something that is no list at all stays for
 * `SpriteSetFormat.validate` to refuse.
 */
export function setUnreadPiecesAside(sheet: SpriteSetData): void {
  const pieces: unknown = sheet.pieces
  if (!Array.isArray(pieces) || pieces.every(isSheetPiece)) return
  ;(sheet as Holder)[UNREAD] = pieces.flatMap((piece: unknown, index) =>
    isSheetPiece(piece) ? [] : [{ index, at: beginOf(piece), piece }],
  )
  sheet.pieces = pieces.filter(isSheetPiece)
}

/** `next`, an edited copy of `sheet`, with what was put aside there. */
export function keepingUnreadPieces(sheet: SpriteSetData, next: SpriteSetData): SpriteSetData {
  const unread = (sheet as Holder)[UNREAD]
  return unread ? ({ ...next, [UNREAD]: unread } as SpriteSetData) : next
}

/** `sheet` as it is written: with every piece that was put aside. */
export function withUnreadPieces(sheet: SpriteSetData): SpriteSetData {
  const unread = unreadPiecesOf(sheet)
  if (unread.length === 0) return sheet
  const pieces: unknown[] = [...(sheet.pieces ?? [])]
  for (const { index, piece } of unread) pieces.splice(index, 0, piece)
  return { ...sheet, pieces: pieces as SheetPiece[] }
}

function beginOf(piece: unknown): UnreadPiece['at'] {
  const { col, row } = (piece ?? {}) as Partial<SheetPiece>
  const isTile = [col, row].every((count) => Number.isInteger(count) && Number(count) >= 0)
  return isTile ? { col: Number(col), row: Number(row) } : null
}

function isIn(piece: SheetPiece, { col, row }: { col: number; row: number }): boolean {
  return col >= piece.col && col < piece.col + piece.columns && row >= piece.row && row < piece.row + piece.rows
}
