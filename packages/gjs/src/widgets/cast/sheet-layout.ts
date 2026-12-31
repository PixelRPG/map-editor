// The picture of a sheet that got more pictures, or wider cells. GTK-free,
// unit-tested.

import type { SpriteSetData } from '@pixelrpg/engine'

import { blank, centred, paste } from './drawn-figure.model.ts'
import type { SheetPicture } from './sheet-profile.ts'

type Grid = Pick<SpriteSetData, 'spriteWidth' | 'spriteHeight' | 'columns' | 'rows' | 'spacing' | 'margin'>

/** Where a picture of a sheet is in its file, in px. */
export const placeOf = ({ spriteWidth, spriteHeight, columns, spacing = 0, margin = 0 }: Grid, id: number) => ({
  x: margin + (id % columns) * (spriteWidth + spacing),
  y: margin + Math.floor(id / columns) * (spriteHeight + spacing),
  width: spriteWidth,
  height: spriteHeight,
})

/** How large the picture of a sheet is, gaps and border included. `null` when the numbers make none: a friend's app may send any. */
export function sheetSize(grid: Grid): { width: number; height: number } | null {
  const { spriteWidth, spriteHeight, columns, rows, spacing = 0, margin = 0 } = grid
  const isSize = [spriteWidth, spriteHeight, columns, rows].every((n) => Number.isSafeInteger(n) && n > 0)
  if (!isSize || ![spacing, margin].every((n) => Number.isSafeInteger(n) && n >= 0)) return null
  return {
    width: columns * spriteWidth + (columns - 1) * spacing + 2 * margin,
    height: rows * spriteHeight + (rows - 1) * spacing + 2 * margin,
  }
}

/**
 * `sheet`, cut as `from` says, laid out anew as `to` says, with the pictures
 * `added` in their cells. Each stays in the middle of its cell and on its lower
 * edge, so the order in which two people add theirs makes no difference.
 */
export function relaidSheet(
  sheet: SheetPicture,
  from: Grid,
  to: Grid,
  added: ReadonlyMap<number, SheetPicture>,
): SheetPicture {
  const size = sheetSize(to)
  if (!size) throw new RangeError('a sheet without a size')
  const result = blank(size.width, size.height)
  const put = (id: number, picture: SheetPicture, box: ReturnType<typeof placeOf>) => {
    const cell = placeOf(to, id)
    paste(result, { picture, box }, centred(box, cell.width, cell.height, cell.x, cell.y))
  }
  for (let id = 0; id < from.columns * from.rows; id++) if (!added.has(id)) put(id, sheet, placeOf(from, id))
  for (const [id, picture] of added) {
    const { spriteWidth, spriteHeight } = to
    const [width, height] = [Math.min(picture.width, spriteWidth), Math.min(picture.height, spriteHeight)]
    put(id, picture, { x: 0, y: 0, width, height })
  }
  return result
}
