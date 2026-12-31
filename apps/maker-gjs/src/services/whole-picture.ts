import { pieceOfSprite, spriteOfPiece } from '@pixelrpg/engine'

import type { PicturePlace, PiecePlace } from './picture-edits.ts'
import { type SearchedSet, searchedPictures } from './starter-names.ts'

/** The longest side of a picture of several tiles one can draw on. On a small phone a pixel of it is still seen, and two fingers bring it nearer. */
const LARGEST_WHOLE = 128

export interface WholePicture extends PiecePlace {
  /** How many of its rows are above the hero. */
  readonly above: number
}

/** The whole picture the tile `spriteId` is a part of; `null` for one by itself, and for one too large to draw on. */
export function wholePicture(sheet: SearchedSet, { spriteSetId, spriteId }: PicturePlace): WholePicture | null {
  const data = searchedPictures(sheet)
  const piece = pieceOfSprite(data, spriteId)?.piece
  if (!piece || piece.columns * piece.rows < 2) return null
  const { columns, rows, above = 0 } = piece
  if (Math.max(columns * data.spriteWidth, rows * data.spriteHeight) > LARGEST_WHOLE) return null
  const spriteIds = Array.from({ length: columns * rows }, (_, at) =>
    spriteOfPiece(data, piece, at % columns, Math.floor(at / columns)),
  )
  const known = new Set(data.sprites.map(({ id }) => id))
  return spriteIds.every((id) => known.has(id)) ? { spriteSetId, spriteIds, columns, above } : null
}
