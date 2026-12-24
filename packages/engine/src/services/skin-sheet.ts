/**
 * The one layout every skin sheet has: a row of window pieces above a row of
 * icons, both flush left. It is fixed so that an author who brings a picture
 * never has to mark a rectangle.
 */

/** Edge length of a window piece, in sheet pixels. */
export const SKIN_PIECE_SIZE = 24
/** Edge length of an icon, in sheet pixels. */
export const SKIN_ICON_SIZE = 16

const PIECES = ['window', 'tab', 'plate', 'button', 'button-down', 'cursor'] as const
const ICONS = ['heart', 'heart-empty', 'coin', 'key', 'attack', 'action', 'pause', 'more', 'done'] as const

export type SkinIcon = (typeof ICONS)[number]
export type SkinPiece = (typeof PIECES)[number] | SkinIcon

/** Every name on the sheet, in reading order. */
export const SKIN_PIECES: readonly SkinPiece[] = [...PIECES, ...ICONS]

/** What a skin picture must measure. */
export const SKIN_SHEET_SIZE = {
  width: Math.max(PIECES.length * SKIN_PIECE_SIZE, ICONS.length * SKIN_ICON_SIZE),
  height: SKIN_PIECE_SIZE + SKIN_ICON_SIZE,
} as const

export interface SkinRect {
  x: number
  y: number
  width: number
  height: number
}

/** Where `piece` sits on the sheet, in sheet pixels. */
export function skinPieceRect(piece: SkinPiece): SkinRect {
  const column = (PIECES as readonly string[]).indexOf(piece)
  if (column >= 0) return { x: column * SKIN_PIECE_SIZE, y: 0, width: SKIN_PIECE_SIZE, height: SKIN_PIECE_SIZE }
  const icon = (ICONS as readonly string[]).indexOf(piece)
  return { x: icon * SKIN_ICON_SIZE, y: SKIN_PIECE_SIZE, width: SKIN_ICON_SIZE, height: SKIN_ICON_SIZE }
}
