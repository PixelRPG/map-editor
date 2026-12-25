// The picture of a sheet that got more pictures, or wider cells. GTK-free,
// unit-tested.

import type { SpriteSetData } from '@pixelrpg/engine'

import { blank, centred, paste } from './drawn-figure.model.ts'
import type { SheetPicture } from './sheet-profile.ts'

type Grid = Pick<SpriteSetData, 'spriteWidth' | 'spriteHeight' | 'columns' | 'rows' | 'spacing' | 'margin'>

const placeOf = ({ spriteWidth, spriteHeight, columns, spacing = 0, margin = 0 }: Grid, id: number) => ({
  x: margin + (id % columns) * (spriteWidth + spacing),
  y: margin + Math.floor(id / columns) * (spriteHeight + spacing),
  width: spriteWidth,
  height: spriteHeight,
})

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
  const last = placeOf(to, to.columns * to.rows - 1)
  const margin = to.margin ?? 0
  const result = blank(last.x + last.width + margin, last.y + last.height + margin)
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
