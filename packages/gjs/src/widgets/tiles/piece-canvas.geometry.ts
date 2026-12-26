/** What the picture of a piece is laid out by, in the pixels of its sheet. */
export interface PieceLayout {
  readonly columns: number
  readonly rows: number
  readonly tileWidth: number
  readonly tileHeight: number
  /** How many rows, from the top, are above the hero. */
  readonly above: number
  /** The hero beside it, `null` without one. */
  readonly hero: { readonly width: number; readonly height: number } | null
}

export interface PlacedPiece {
  /** Screen pixels per pixel of the sheet. */
  readonly scale: number
  readonly width: number
  readonly height: number
  /** Where the picture begins, in screen pixels. */
  readonly x: number
  readonly y: number
  /** Where the hero stands: its top left corner. */
  readonly heroX: number
  readonly heroY: number
}

/** How large the whole may get: beside the sheet, and on a phone, where the row and the button below it are to stay in sight. */
export const PIECE_WIDTH = 220
export const PIECE_HEIGHT = 220
export const PHONE_PIECE_HEIGHT = 150
/** A tile larger than this is only blown up. */
const LARGEST_TILE = 56

/**
 * The picture with the hero at its right edge, half of the hero over it: what
 * is above the hero hides that half. The hero stands on the last row that is
 * above, or on the ground where nothing is.
 */
export function placePiece(layout: PieceLayout, room = PIECE_HEIGHT): PlacedPiece {
  const { columns, rows, tileWidth, tileHeight, above, hero } = layout
  const [wide, tall] = [columns * tileWidth, rows * tileHeight]
  const beside = hero ? hero.width / 2 : 0
  // The head of a hero in the first row sticks out, whatever the line says: moving it must not move the picture.
  const over = hero ? Math.max(0, hero.height - tileHeight) : 0
  const most = Math.min(
    PIECE_WIDTH / (wide + beside),
    room / (tall + over),
    LARGEST_TILE / Math.max(tileWidth, tileHeight),
  )
  const scale = most >= 1 ? Math.floor(most) : most
  const feet = (above > 0 ? above : rows) * tileHeight
  return {
    scale,
    width: Math.ceil((wide + beside) * scale),
    height: Math.ceil((tall + over) * scale),
    x: 0,
    y: over * scale,
    heroX: (wide - beside) * scale,
    heroY: (over + feet - (hero?.height ?? 0)) * scale,
  }
}

/** Which line `y` is nearest to: at least the last row stays below it. */
export function aboveAt(y: number, placed: PlacedPiece, { rows, tileHeight }: PieceLayout): number {
  const row = Math.round((y - placed.y) / (tileHeight * placed.scale))
  return Math.min(Math.max(row, 0), rows - 1)
}
