import type Gtk from '@girs/gtk-4.0'
import {
  type EngineEvent,
  type EngineEventMap,
  isPieceStamp,
  type ObjectPlacement,
  type TileStamp,
} from '@pixelrpg/engine'
import { forInput } from '@pixelrpg/gjs'
import { gettext as _, ngettext } from 'gettext'

type Taken = EngineEventMap[EngineEvent.PIECE_TAKEN]
type Laid = EngineEventMap[EngineEvent.PIECE_LAID]

/** What the next tap does with what is in the hand. */
export const putItThereWords = (window: Gtk.Widget): string =>
  forInput(window, { mouse: _('Click the map to put it there.'), finger: _('Tap the map to put it there.') })

/** What a piece of the map is called where its picture alone does not say it. Short: it stands in the top bar. */
export function pieceName({ columns, rows }: { columns: number; rows: number }): string {
  return _('Piece %s').replace('%s', () => `${columns} × ${rows}`)
}

/** A thing in a piece, as somebody knows it. */
export interface KnownThing {
  readonly name: string
  /** The map behind a door, `null` for everything that leads nowhere. */
  readonly leadsTo: string | null
}

/** More names than this are a list nobody reads in a toast. */
const MOST_NAMES = 3

/** What to say once a frame was drawn, `null` when all of it is in the hand. */
export function takenWords(
  { stamp, atLimit }: Pick<Taken, 'stamp' | 'atLimit'>,
  known: (placement: ObjectPlacement) => KnownThing,
): string | null {
  if (!stamp) return _('There is nothing here to take.')
  const things = (stamp.piece?.things ?? []).map(({ placement }) => known(placement))
  if (things.length > 0) return alongWords(things)
  return atLimit ? _('A piece cannot be bigger than this.') : null
}

/** A copied door leads to the same map as the first, which one has to know before there are three houses with one room. */
function alongWords(things: readonly KnownThing[]): string {
  const [first] = things
  if (things.length === 1 && first.leadsTo !== null)
    // Translators: first the name of a door, then of the map behind it.
    return fill(_('“%1$s” comes along and leads to “%2$s”.'), first.name, first.leadsTo)
  const times = [...Map.groupBy(things, ({ name }) => name)].map(([name, all]) =>
    // Translators: a name in quotation marks.
    (all.length > 1 ? `${all.length} × ` : '').concat(_('“%s”').replace('%s', () => name)),
  )
  const names = [...times.slice(0, MOST_NAMES), ...(times.length > MOST_NAMES ? ['…'] : [])].join(', ')
  // Translators: %s is a list of names, each already in quotation marks.
  const words = [ngettext('Comes along: %s.', 'Come along: %s.', things.length).replace('%s', () => names)]
  for (const [to, doors] of Map.groupBy(things, ({ leadsTo }) => leadsTo)) {
    // Translators: first the name of a door, then of the map behind it.
    if (to !== null && words.length < 2) words.push(fill(_('“%1$s” leads to “%2$s”.'), doors[0].name, to))
  }
  return words.join(' ')
}

const fill = (words: string, first: string, second: string) =>
  words.replace(/%([12])\$s/g, (_all, which) => (which === '1' ? first : second))

/** The same piece without its signs, doors and people; `null` when nothing else is in it. */
export function withoutThings(stamp: TileStamp): TileStamp | null {
  if (!isPieceStamp(stamp) || !stamp.piece.things || stamp.piece.layers.length === 0) return null
  const { things: _things, ...piece } = stamp.piece
  return { ...stamp, piece }
}

/** What to say once a piece was laid, `null` when it lies as it was taken. */
export function laidWords({ closed, sheetGone }: Pick<Laid, 'closed' | 'sheetGone'>): string | null {
  if (sheetGone) return _('This piece needs a tileset that is not here any more.')
  return closed ? _('One layer is locked or hidden, so its part is missing.') : null
}
