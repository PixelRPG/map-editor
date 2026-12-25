import type { EngineEvent, EngineEventMap } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

type Taken = EngineEventMap[EngineEvent.PIECE_TAKEN]
type Laid = EngineEventMap[EngineEvent.PIECE_LAID]

/** What a piece of the map is called where its picture alone does not say it. Short: it stands in the top bar. */
export function pieceName({ columns, rows }: { columns: number; rows: number }): string {
  return _('Piece %s').replace('%s', `${columns} × ${rows}`)
}

/** What to say once a frame was drawn, `null` when all of it is in the hand. */
export function takenWords({ stamp, things, atLimit }: Taken): string | null {
  if (things > 0) return _('Signs, doors and people stay where they are.')
  if (!stamp) return _('There is nothing here to take.')
  return atLimit ? _('A piece cannot be bigger than this.') : null
}

/** What to say once a piece was laid, `null` when it lies as it was taken. */
export function laidWords({ moved, closed, sheetGone }: Omit<Laid, 'mapId'>): string | null {
  if (sheetGone) return _('This piece needs a tileset that is not here any more.')
  if (closed) return _('One layer is locked or hidden, so its part is missing.')
  return moved.length > 0 ? _('This map has fewer layers. The rest went to the nearest one.') : null
}
