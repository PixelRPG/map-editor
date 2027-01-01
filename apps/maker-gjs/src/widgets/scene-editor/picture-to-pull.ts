import {
  buildingsIn,
  pictureOfBuilding,
  type SheetPiece,
  type SpriteSetData,
  spriteOfPiece,
  type TileStamp,
} from '@pixelrpg/engine'
import type { SheetSpan } from '@pixelrpg/gjs'

import type { PiecePlace } from '../../services/picture-edits.ts'
import { isPlainPull } from '../../services/pulled-picture.ts'

type Sheets = ReadonlyMap<string, { readonly data?: SpriteSetData }>

/**
 * The picture in the hand somebody can say of how it gets larger: a `block` of a sheet that is one picture, or the
 * building in `stamp`. `null` for a single tile, and for a house with rooms or colours, which the page cannot show.
 */
export function pictureToPull(
  sheets: Sheets | undefined,
  stamp: TileStamp | undefined,
  held: { readonly sheet: string; readonly block: SheetSpan } | '' | null,
): PiecePlace | null {
  if (stamp) {
    const { plan, spriteSetId } = stamp.building ?? {}
    const sheet = spriteSetId && sheets?.get(spriteSetId)?.data
    if (!sheet || !plan || !isPlainPull(plan)) return null
    const piece = pictureOfBuilding(sheet, plan)
    return piece && placeOf(sheet, spriteSetId, piece)
  }
  const sheet = held && sheets?.get(held.sheet)?.data
  if (!sheet || sheet.kind === 'character') return null
  const { col, row, columns, rows } = held.block
  const piece = sheet.pieces?.find(
    (one) => one.col === col && one.row === row && one.columns === columns && one.rows === rows,
  )
  if (!piece || piece.columns * piece.rows < 2) return null
  // Another brush than the building itself: its picture among the tiles.
  const building = buildingsIn(sheet).find((one) => pictureOfBuilding(sheet, one) === piece)
  return building && !isPlainPull(building) ? null : placeOf(sheet, held.sheet, piece)
}

const placeOf = (sheet: SpriteSetData, spriteSetId: string, piece: SheetPiece): PiecePlace => ({
  spriteSetId,
  columns: piece.columns,
  spriteIds: Array.from({ length: piece.columns * piece.rows }, (_, at) =>
    spriteOfPiece(sheet, piece, at % piece.columns, Math.floor(at / piece.columns)),
  ),
})
