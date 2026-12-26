import { type EngineEvent, type EngineEventMap, isPieceStamp, type TileStamp } from '@pixelrpg/engine'
import { gettext as _, ngettext } from 'gettext'

type Taken = EngineEventMap[EngineEvent.PIECE_TAKEN]
type Laid = EngineEventMap[EngineEvent.PIECE_LAID]

/** What a piece of the map is called where its picture alone does not say it. Short: it stands in the top bar. */
export function pieceName({ columns, rows }: { columns: number; rows: number }): string {
  return _('Piece %s').replace('%s', `${columns} × ${rows}`)
}

/** What to say once a frame was drawn, `null` when all of it is in the hand. */
export function takenWords({ stamp, things, atLimit }: Taken): string | null {
  if (!stamp) return _('There is nothing here to take.')
  if (things > 0)
    return ngettext('%d thing comes along.', '%d things come along.', things).replace('%d', String(things))
  return atLimit ? _('A piece cannot be bigger than this.') : null
}

/** The same piece without its signs, doors and people; `null` when nothing else is in it. */
export function withoutThings(stamp: TileStamp): TileStamp | null {
  if (!isPieceStamp(stamp) || !stamp.piece.things || stamp.piece.layers.length === 0) return null
  const { things: _things, ...piece } = stamp.piece
  return { ...stamp, piece }
}

/** What to say once a piece was laid, `null` when it lies as it was taken. */
export function laidWords({ moved, closed, sheetGone }: Omit<Laid, 'mapId'>): string | null {
  if (sheetGone) return _('This piece needs a tileset that is not here any more.')
  if (closed) return _('One layer is locked or hidden, so its part is missing.')
  // Any other plane looks the same on the one beside it. A roof does not: the hero walks over it.
  return moved.includes('overlay')
    ? _('This map has no layer above the hero, so all of it lies below. Add one on the page “Layers”.')
    : null
}
