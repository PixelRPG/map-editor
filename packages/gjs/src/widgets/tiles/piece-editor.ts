import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import type Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import { SignalScope } from '../../utils/signal-scope.ts'
import { calmNumberRow } from '../common/number-row.ts'
import { PieceCanvas, type ShownPiece } from './piece-canvas.ts'

import Template from './piece-editor.blp'

GObject.type_ensure(PieceCanvas.$gtype)

export interface PieceEditorSignals extends Adw.Bin.SignalSignatures {
  /** The marked tiles are one picture, with so many rows above the hero. */
  'piece-made': (above: number) => void
  /** Another part of the picture is above the hero. */
  'piece-moved': (above: number) => void
  /** Its tiles are single ones again. */
  'piece-apart': () => void
}

/**
 * Says of the tiles marked on a sheet that they are one picture, and how much
 * of it is above the hero. Until they are one, the line only shows what would
 * be; afterwards every move of it counts.
 */
export class PieceEditor extends Adw.Bin {
  declare _title_label: Gtk.Label
  declare _hint_label: Gtk.Label
  declare _canvas: PieceCanvas
  declare _line_label: Gtk.Label
  declare _above_list: Gtk.ListBox
  declare _above_row: Adw.SpinRow
  declare _above_adjustment: Gtk.Adjustment
  declare _make_button: Gtk.Button
  declare _apart_button: Gtk.Button

  private _isPiece = false
  /** The number in the row was put there, not typed. */
  private _isShowing = false
  private _signals = new SignalScope()

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgPieceEditor',
        Template,
        InternalChildren: [
          'title_label',
          'hint_label',
          'canvas',
          'line_label',
          'above_list',
          'above_row',
          'above_adjustment',
          'make_button',
          'apart_button',
        ],
        Signals: {
          'piece-made': { param_types: [GObject.TYPE_INT] },
          'piece-moved': { param_types: [GObject.TYPE_INT] },
          'piece-apart': {},
        },
      },
      PieceEditor,
    )
  }

  declare connect: GObject.SignalMethods<this, PieceEditorSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, PieceEditorSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, PieceEditorSignals>['emit']

  constructor() {
    super()
    calmNumberRow(this._above_row)
    this.showPiece(null, false)
  }

  vfunc_map(): void {
    super.vfunc_map()
    this._signals.connect(this._canvas, 'above-moved', (_c: PieceCanvas, above: number) => this._showNumber(above))
    this._signals.connect(this._canvas, 'above-chosen', (_c: PieceCanvas, above: number) => this._choose(above))
    this._signals.connect(this._above_row, 'notify::value', () => {
      if (this._isShowing) return
      this._canvas.setAbove(this.above)
      this._choose(this.above)
    })
    this._signals.connect(this._make_button, 'clicked', () => this.emit('piece-made', this.above))
    this._signals.connect(this._apart_button, 'clicked', () => this.emit('piece-apart'))
  }

  vfunc_unmap(): void {
    this._signals.disconnectAll()
    super.vfunc_unmap()
  }

  /** What the line says now. */
  get above(): number {
    return Math.round(this._above_row.get_value())
  }

  setPhone(isPhone: boolean): void {
    this._canvas.setPhone(isPhone)
  }

  /** Ask about the marked tiles. `null` where nothing is marked, `isPiece` where they are a picture already. */
  showPiece(shown: ShownPiece | null, isPiece: boolean): void {
    const rows = shown?.piece.rows ?? 1
    this._isPiece = isPiece
    this._canvas.showPiece(shown)
    this._isShowing = true
    this._above_adjustment.set_upper(rows - 1)
    this._isShowing = false
    this._showNumber(shown?.piece.above ?? 0)
    this._title_label.set_label(
      !shown ? _('What belongs together?') : isPiece ? _('This is one picture') : _('Is this one picture?'),
    )
    this._hint_label.set_visible(!shown)
    this._canvas.set_visible(shown !== null)
    for (const part of [this._line_label, this._above_list]) part.set_visible(rows > 1)
    this._make_button.set_visible(shown !== null && !isPiece)
    this._apart_button.set_visible(isPiece)
  }

  private _showNumber(above: number): void {
    this._isShowing = true
    this._above_row.set_value(above)
    this._isShowing = false
  }

  private _choose(above: number): void {
    if (this._isPiece) this.emit('piece-moved', above)
  }
}

GObject.type_ensure(PieceEditor.$gtype)
