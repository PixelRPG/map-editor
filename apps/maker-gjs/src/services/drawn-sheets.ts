import { ownDrawingsLabel } from './figures.ts'

/** What the id of a sheet with small drawings begins with. The person may give the sheet another name. */
export const OWN_DRAWINGS = 'own-drawings'
/** What the id of a sheet with large drawings begins with. */
export const OWN_PIECES = 'own-pieces'

/** Whether a sheet is one with small drawings, whoever of a game with friends it belongs to. */
export const isOwnDrawings = (spriteSetId: string): boolean => `${spriteSetId}-`.startsWith(`${OWN_DRAWINGS}-`)
/** The same for the large ones. */
export const isOwnPieces = (spriteSetId: string): boolean => spriteSetId.startsWith(OWN_PIECES)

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
  return small ? nameOf(small) : ownDrawingsLabel()
}

/**
 * `sheets` with the drawn ones as one, the first of all: the first of them, called so, and what `join` makes of them all.
 */
export function drawnAsOne<T extends Sheet & { readonly name: string }>(
  sheets: readonly T[],
  join: (drawn: readonly T[]) => Partial<T>,
): T[] {
  const ordered = drawnFirst(sheets)
  const drawn = ordered.filter(isDrawnSheet)
  if (drawn.length === 0) return ordered
  const one = { ...drawn[0], name: nameOfDrawn(ordered, ({ name }) => name), ...join(drawn) }
  return [one, ...ordered.slice(drawn.length)]
}

/** The sheets that one entry stands for: of one that somebody drew all of them in `sheets`, else the sheet itself. */
export const sheetsBehind = (id: string, sheets: readonly Sheet[]): string[] =>
  isDrawnSheet({ id })
    ? drawnFirst(sheets)
        .filter(isDrawnSheet)
        .map((one) => one.id)
    : [id]
