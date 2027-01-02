import { gettext as _ } from 'gettext'

import { isOwnDrawings } from './own-drawings.ts'
import { isOwnPieces } from './piece-on-sheet.ts'

interface Sheet {
  readonly id: string
}

/**
 * Whether somebody drew what is on a sheet. That the small pictures are in one file and the large ones in others is no
 * matter of whoever looks for their tree: wherever sheets are listed, all of these are one entry, the first of them.
 */
export const isDrawnSheet = ({ id }: Sheet): boolean => isOwnDrawings(id) || isOwnPieces(id)

/** `sheets` with the drawn ones before all others, the small pictures first. */
export function drawnFirst<T extends Sheet>(sheets: readonly T[]): T[] {
  const small = sheets.filter(({ id }) => isOwnDrawings(id))
  const large = sheets.filter(({ id }) => isOwnPieces(id))
  return [...small, ...large, ...sheets.filter((one) => !isDrawnSheet(one))]
}

/** What all the drawn sheets are called as one. A name somebody gave the small pictures is that of all. */
export function nameOfDrawn<T extends Sheet>(sheets: readonly T[], nameOf: (sheet: T) => string): string {
  const small = sheets.find(({ id }) => isOwnDrawings(id))
  return small ? nameOf(small) : _('Own drawings')
}
