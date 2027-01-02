import type { SpriteSetData } from '@pixelrpg/engine'

import { isOwnDrawings } from './own-drawings.ts'
import { isOwnPieces } from './piece-on-sheet.ts'
import { cellOfPicture, coverOf, type SheetRegion } from './starter-packs.ts'

/**
 * The part that stands for a sheet somebody drew: the last picture on it. Of the whole sheet one would see a dot, for
 * it is mostly empty at first. `undefined` for any other sheet.
 */
export function coverOfDrawn(id: string, sheet: SpriteSetData): SheetRegion | undefined {
  const last = isOwnPieces(id) ? sheet.pieces?.at(-1) : undefined
  if (last) return coverOf({ cover: last, pictures: {} }, sheet)
  if (!isOwnPieces(id) && !isOwnDrawings(id)) return undefined
  return cellOfPicture(sheet, Math.max(...sheet.sprites.map((sprite) => sprite.id)))
}
