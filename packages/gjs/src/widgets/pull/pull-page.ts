import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import type { PicturePart } from '../picture/picture-part.ts'
import { type LooksOnPage, LooksRow } from './looks-row.ts'
import Template from './pull-page.blp'
import { type DrawnPull, PulledDrawing } from './pulled-drawing.ts'
import { type PulledShape, PulledView } from './pulled-view.ts'
import { type WindowsOnPage, WindowsRow } from './windows-row.ts'

GObject.type_ensure(PulledView.$gtype)
GObject.type_ensure(PulledDrawing.$gtype)
GObject.type_ensure(LooksRow.$gtype)
GObject.type_ensure(WindowsRow.$gtype)

/** What the page shows. */
export interface PullOnPage extends DrawnPull {
  readonly shape: PulledShape
  /** How many pieces beside the picture are in use. */
  readonly pieces: number
  /** Whether somebody painted these themselves, and not the app. */
  readonly arePiecesOwn: boolean
  /** Whether it gets larger at all. */
  readonly getsLarger: boolean
  /** Its other colours; `null` where nothing of it can have another one. */
  readonly looks: LooksOnPage | null
  /** Whether its windows come again, too; `null` where none can. */
  readonly windows: WindowsOnPage | null
}

export interface PullPageStart {
  readonly name: string
  readonly isPulled: boolean
  readonly ground: PicturePart | null
  readonly tile: number
}

interface PullPageSignals extends Adw.Bin.SignalSignatures {
  'column-tapped': (column: number) => void
  'row-tapped': (row: number) => void
  'door-tapped': (x: number, y: number) => void
  'windows-tapped': (comeAgain: boolean) => void
  'look-tapped': (at: number) => void
  'own-look-tapped': () => void
  /** A part of the house, and the colour somebody chose for it. */
  'colour-taken': (part: string, colour: string) => void
  'pieces-wanted': () => void
  cancelled: () => void
  stopped: () => void
  done: () => void
}

/**
 * How a picture gets larger: it stands there larger already, and below or beside it somebody taps what may come more
 * than once, until it looks right. It begins with a good guess, so most only look, pull once and are done.
 */
export class PullPage extends Adw.Bin {
  private declare _pulled_view: PulledView
  private declare _drawing: PulledDrawing
  private declare _how: Gtk.Label
  private declare _pieces_row: Gtk.Box
  private declare _pieces_words: Gtk.Label
  private declare _door_mark: Gtk.Widget
  private declare _door_words: Gtk.Label
  private declare _windows_row: WindowsRow
  private declare _looks_row: LooksRow
  private declare _name_row: Adw.EntryRow
  private declare _stop_group: Gtk.Widget
  private declare _done_button: Gtk.Button
  private declare _low_done_button: Gtk.Button
  private readonly _proposed: string

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgPullPage',
        Template,
        InternalChildren: [
          'pulled_view',
          'drawing',
          'how',
          'pieces_row',
          'pieces_words',
          'door_mark',
          'door_words',
          'windows_row',
          'looks_row',
          'name_row',
          'stop_group',
          'done_button',
          'low_done_button',
        ],
        Signals: {
          'column-tapped': { param_types: [GObject.TYPE_INT] },
          'row-tapped': { param_types: [GObject.TYPE_INT] },
          'door-tapped': { param_types: [GObject.TYPE_INT, GObject.TYPE_INT] },
          'windows-tapped': { param_types: [GObject.TYPE_BOOLEAN] },
          'look-tapped': { param_types: [GObject.TYPE_INT] },
          'own-look-tapped': {},
          'colour-taken': { param_types: [GObject.TYPE_STRING, GObject.TYPE_STRING] },
          'pieces-wanted': {},
          cancelled: {},
          stopped: {},
          done: {},
        },
      },
      PullPage,
    )
  }

  declare connect: GObject.SignalMethods<this, PullPageSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, PullPageSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, PullPageSignals>['emit']

  constructor({ name, isPulled, ground, tile }: PullPageStart) {
    super()
    this._proposed = name
    this._name_row.set_text(name)
    this._stop_group.set_visible(isPulled)
    this._pulled_view.setGround(ground, tile)
    this._pulled_view.update_property(
      [Gtk.AccessibleProperty.LABEL],
      [_('Your picture, pulled larger. The arrow keys pull its corner.')],
    )
  }

  get title(): string {
    return _('Size and colours')
  }

  /** What has the keys first. */
  get view(): PulledView {
    return this._pulled_view
  }

  /** Its name; one that was wiped out is as it was proposed. */
  get called(): string {
    return this._name_row.get_text().trim() || this._proposed
  }

  setPull(now: PullOnPage): void {
    this._pulled_view.setShape(now.shape)
    this._drawing.setPull(now)
    this._windows_row.setWindows(now.windows)
    this._looks_row.setLooks(now.looks)
    this._how.set_label(
      now.getsLarger
        ? _('Pull at the corner, and tap the handles at the edge until it looks good.')
        : _('Nothing comes more often yet. Tap a handle at the edge: what is blue then comes more often.'),
    )
    this._pieces_row.set_visible(now.pieces > 0)
    this._pieces_words.set_label(piecesWords(now))
    this._door_mark.set_visible(now.door !== null)
    this._door_words.set_label(
      now.door
        ? _('The door comes only once. Tap the picture if it is somewhere else.')
        : _('Is there a door? Tap it in the picture, and it comes only once.'),
    )
    for (const button of [this._done_button, this._low_done_button]) button.set_sensitive(now.getsLarger)
  }

  protected _onColumn(_drawing: PulledDrawing, column: number): void {
    this.emit('column-tapped', column)
  }

  protected _onRow(_drawing: PulledDrawing, row: number): void {
    this.emit('row-tapped', row)
  }

  protected _onDoor(_drawing: PulledDrawing, x: number, y: number): void {
    this.emit('door-tapped', x, y)
  }

  protected _onWindows(_row: WindowsRow, comeAgain: boolean): void {
    this.emit('windows-tapped', comeAgain)
  }

  protected _onLook(_row: LooksRow, at: number): void {
    this.emit('look-tapped', at)
  }

  protected _onOwnLook(): void {
    this.emit('own-look-tapped')
  }

  protected _onColour(_row: LooksRow, part: string, colour: string): void {
    this.emit('colour-taken', part, colour)
  }

  protected _onPieces(): void {
    this.emit('pieces-wanted')
  }

  protected _onCancel(): void {
    this.emit('cancelled')
  }

  protected _onStop(): void {
    this.emit('stopped')
  }

  protected _onDone(): void {
    this.emit('done')
  }
}

function piecesWords({ pieces, arePiecesOwn }: PullOnPage): string {
  if (arePiecesOwn) return _('You painted the pieces in between.')
  return pieces === 1
    ? _('Nothing fitted yet. So the app painted one more piece.')
    : _('Nothing fitted yet. So the app painted two more pieces.')
}
