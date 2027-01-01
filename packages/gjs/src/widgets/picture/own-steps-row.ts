import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { Picture } from '@pixelrpg/drawing'
import { gettext as _ } from 'gettext'

import { signalsOf } from '../../utils/discard.ts'
import { fillPlaceholders } from '../../utils/placeholders.ts'
import { MOST_WITH_WORDS } from './paper-rows.ts'
import { PictureRow } from './picture-row.ts'
import { FINGERTIP } from './pixel-canvas.geometry.ts'

/** The longest side of a small picture: eight of them beside each other on a phone, and on one that lies on its side. */
const SIDE = 32
const TIGHT_SIDE = 24
const TIGHT_BUTTON = 32

export interface OwnStepsRowSignals extends Gtk.Box.SignalSignatures {
  /** Somebody goes to this step. */
  chosen: (at: number) => void
  /** One more tap on a step. */
  again: (at: number) => void
  /** One more of them. */
  add: () => void
}

/** A picture and the steps somebody draws for it, in the order in which the game shows them. */
export class OwnStepsRow extends Gtk.Box {
  private readonly _row = new PictureRow({ hexpand: true })
  private readonly _add = new Gtk.Button({
    iconName: 'list-add-symbolic',
    tooltipText: _('One more step'),
    widthRequest: FINGERTIP,
    heightRequest: FINGERTIP,
    cssClasses: ['flat'],
  })
  private _count = 0
  private _hasRoom = false
  private _isTight = false

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgOwnStepsRow',
        Properties: {
          // Where there is room for words beside the pictures.
          'has-room': GObject.ParamSpec.boolean('has-room', null, null, GObject.ParamFlags.READWRITE, false),
          // Where every pixel of width belongs to the picture itself.
          'is-tight': GObject.ParamSpec.boolean('is-tight', null, null, GObject.ParamFlags.READWRITE, false),
        },
        Signals: {
          chosen: { param_types: [GObject.TYPE_INT] },
          again: { param_types: [GObject.TYPE_INT] },
          add: {},
        },
      },
      OwnStepsRow,
    )
  }

  declare connect: GObject.SignalMethods<this, OwnStepsRowSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, OwnStepsRowSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, OwnStepsRowSignals>['emit']

  constructor(params: Partial<Gtk.Box.ConstructorProps> = {}) {
    super({ cssClasses: ['drawing-papers'], visible: false, ...params })
    this._add.update_property([Gtk.AccessibleProperty.LABEL], [_('One more step')])
    this._row.side = SIDE
    this._row.isMany = true
    this.append(this._row)
    this.append(this._add)
    const signals = signalsOf(this)
    signals.connect(this._row, 'chosen', (_r: PictureRow, at: number) => this.emit('chosen', at))
    signals.connect(this._row, 'again', (_r: PictureRow, at: number) => this.emit('again', at))
    signals.connect(this._add, 'clicked', () => this.emit('add'))
  }

  get hasRoom(): boolean {
    return this._hasRoom ?? false
  }

  set hasRoom(hasRoom: boolean) {
    if (this._hasRoom === hasRoom) return
    this._hasRoom = hasRoom
    this._showWords()
    this.notify('has-room')
  }

  get isTight(): boolean {
    return this._isTight ?? false
  }

  set isTight(isTight: boolean) {
    if (this._isTight === isTight) return
    this._isTight = isTight
    this._row.side = isTight ? TIGHT_SIDE : SIDE
    this._add.set_size_request(isTight ? TIGHT_BUTTON : FINGERTIP, FINGERTIP)
    this.notify('is-tight')
  }

  /** The picture and its steps behind it; none and the row is away. `canAdd`: there may be one more. */
  setSteps(pictures: readonly Picture[], below: Picture | null, canAdd: boolean): void {
    this.set_visible(pictures.length > 0)
    if (pictures.length !== this._count) {
      this._count = pictures.length
      this._row.setPictures(pictures.map((_picture, at) => ({ name: nameOfStep(at) })))
      this._showWords()
      this._row.label = _('The picture and its steps')
    }
    for (const [at, picture] of pictures.entries()) this._row.setPicture(at, picture, below)
    this._add.set_visible(canAdd)
  }

  setActive(at: number): void {
    this._row.setActive(at)
  }

  /** Who else is at this one. */
  setMarks(at: number, colours: readonly string[]): void {
    this._row.setMarks(at, colours)
  }

  /** What belongs beside one of them finds its button there. */
  buttonAt(at: number): Gtk.Widget | null {
    return this._row.buttonAt(at)
  }

  private _showWords(): void {
    this._row.picturesOnly = !(this._hasRoom && this._count <= MOST_WITH_WORDS)
  }
}

/** The first one is the picture itself. */
export function nameOfStep(at: number): string {
  if (at === 0) return _('Picture')
  // Translators: one of the pictures that come one after the other when something moves; %d is its number.
  return fillPlaceholders(_('Step %d'), at)
}

GObject.type_ensure(OwnStepsRow.$gtype)
