import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import type { Picture } from '@pixelrpg/drawing'
import { gettext as _ } from 'gettext'

import { signalsOf } from '../../utils/discard.ts'
import { FINGERTIP } from './pixel-canvas.geometry.ts'
import { SmallPicture, type TileCount } from './small-picture.ts'

export interface PictureRowSignals extends Adw.Bin.SignalSignatures {
  /** Somebody goes to the picture at this place of the row. */
  chosen: (at: number) => void
}

/** The pictures one draws together, each small and with its name. The one on the page is marked. */
export class PictureRow extends Adw.Bin {
  private readonly _group = new Adw.ToggleGroup({ homogeneous: true, cssClasses: ['drawing-pictures'] })
  private _small: readonly SmallPicture[] = []
  private _isNamesOnly = false
  private _isPicturesOnly = false
  private _isOfSizes = false
  private _isFilling = false
  private _words: readonly Gtk.Label[] = []

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgPictureRow',
        Properties: {
          // Where every pixel of width belongs to the picture itself.
          'names-only': GObject.ParamSpec.boolean('names-only', null, null, GObject.ParamFlags.READWRITE, false),
        },
        Signals: { chosen: { param_types: [GObject.TYPE_INT] } },
      },
      PictureRow,
    )
  }

  declare connect: GObject.SignalMethods<this, PictureRowSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, PictureRowSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, PictureRowSignals>['emit']

  constructor(params: Partial<Adw.Bin.ConstructorProps> = {}) {
    super(params)
    this._group.update_property([Gtk.AccessibleProperty.LABEL], [_('Pictures')])
    this.set_child(this._group)
    signalsOf(this).connect(this._group, 'notify::active', () => {
      if (!this._isFilling) this.emit('chosen', this._group.get_active())
    })
  }

  get namesOnly(): boolean {
    return this._isNamesOnly ?? false
  }

  set namesOnly(isNamesOnly: boolean) {
    if (this._isNamesOnly === isNamesOnly) return
    this._isNamesOnly = isNamesOnly
    for (const small of this._small) small.set_visible(!isNamesOnly || this._isOfSizes)
    this.notify('names-only')
  }

  /** Without names beside them: a tooltip has them, and a screen reader says them. */
  set picturesOnly(isPicturesOnly: boolean) {
    this._isPicturesOnly = isPicturesOnly
    for (const word of this._words) word.set_visible(!isPicturesOnly)
    this._moveTogether()
  }

  /** Closer together where there are no words: the sizes never have any. */
  private _moveTogether(): void {
    if (this._isPicturesOnly || this._isOfSizes) this._group.add_css_class('alone')
    else this._group.remove_css_class('alone')
  }

  /** What a screen reader says of the whole row. */
  set label(label: string) {
    this._group.update_property([Gtk.AccessibleProperty.LABEL], [label])
  }

  /** Those with `tiles` are the same picture in several sizes: the drawing says more than a name would. */
  setPictures(pictures: readonly { readonly name: string; readonly tiles?: TileCount }[]): void {
    this._isFilling = true
    this._group.remove_all()
    this._isOfSizes = pictures.some(({ tiles }) => tiles)
    this._moveTogether()
    if (this._isOfSizes) {
      // Translators: a screen reader says it of the choice between a picture of one tile and of several.
      this._group.update_property([Gtk.AccessibleProperty.LABEL], [_('How large the picture is')])
      this._group.set_halign(Gtk.Align.CENTER)
    }
    this._small = pictures.map(({ tiles }) => new SmallPicture(tiles, { visible: !this._isNamesOnly || !!tiles }))
    this._words = pictures.map(({ name }) => {
      return new Gtk.Label({ label: name, ellipsize: Pango.EllipsizeMode.END, visible: !this._isPicturesOnly })
    })
    pictures.forEach(({ name, tiles }, at) => {
      const box = new Gtk.Box({ spacing: 6, halign: Gtk.Align.CENTER, heightRequest: FINGERTIP })
      box.append(this._small[at])
      if (tiles) box.set_size_request(FINGERTIP, FINGERTIP)
      else box.append(this._words[at])
      this._group.add(new Adw.Toggle({ child: box, tooltip: name }))
    })
    this._isFilling = false
  }

  setPicture(at: number, picture: Picture, below: Picture | null, guide: Picture | null = null): void {
    this._small[at]?.setLayers(picture, below, guide)
  }

  setActive(at: number): void {
    this._group.set_active(at)
  }
}

GObject.type_ensure(PictureRow.$gtype)
