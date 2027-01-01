import {
  changeBetween,
  emptyPicture,
  packedChange,
  type Picture,
  type Size,
  unpackedChange,
  withChange,
} from '@pixelrpg/drawing'
import { sameJsonValue } from '@pixelrpg/engine'

import type { PieceOnSheet } from '../services/piece-on-sheet.ts'
import { Refusal } from './tool.ts'

/** A picture of several tiles as a file has it. */
export interface StoredPiece extends Omit<PieceOnSheet, 'picture' | 'more'>, StoredPicture {
  readonly more?: Pick<NonNullable<PieceOnSheet['more']>, 'sprites'> & StoredPicture
}

interface StoredPicture extends Size {
  readonly pixels: ReturnType<typeof packedChange>
}

export function storedPiece({ picture, more, ...piece }: PieceOnSheet): StoredPiece {
  return {
    ...{ ...piece, ...storedPicture(picture) },
    ...(more && { more: { sprites: more.sprites, ...storedPicture(more.picture) } }),
  }
}

function storedPicture(picture: Picture): StoredPicture {
  const { width, height } = picture
  return { width, height, pixels: packedChange(changeBetween(emptyPicture(picture), picture)) }
}

/** As it was; a {@link Refusal} where the file of the step `called` so is damaged. */
export function readPiece({ width, height, pixels, more, ...piece }: StoredPiece, called: string): PieceOnSheet {
  return {
    ...{ ...piece, picture: readPicture({ width, height, pixels }, called) },
    ...(more && { more: { sprites: more.sprites, picture: readPicture(more, called) } }),
  }
}

function readPicture({ width, height, pixels }: StoredPicture, called: string): Picture {
  const change = unpackedChange(pixels, { left: 0, top: 0, width, height })
  if (!change) throw new Refusal(`"${called}" cannot be read any more.`)
  return withChange(emptyPicture({ width, height }), change)
}

export function isSamePiece(
  { picture, more, ...one }: PieceOnSheet,
  { picture: other, more: its, ...two }: PieceOnSheet,
): boolean {
  const isAlike = (a?: Picture, b?: Picture) => a === b || (!!a && !!b && changeBetween(a, b).cells.length === 0)
  return (
    sameJsonValue([one, more?.sprites ?? []], [two, its?.sprites ?? []]) &&
    isAlike(picture, other) &&
    isAlike(more?.picture, its?.picture)
  )
}
