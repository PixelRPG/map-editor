import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import type { Picture, Size } from '@pixelrpg/drawing'
import { gettext as _ } from 'gettext'

import { signalsOf } from '../../utils/discard.ts'
import { textureOf } from '../cast/drawing-picture.ts'
import { rect } from './canvas-paint.ts'
import { FINGERTIP } from './pixel-canvas.geometry.ts'

const HEIGHT = 32

/** A picture small, on what lies below it. */
class SmallPicture extends Gtk.Widget {
  private _size: Size = { width: 1, height: 1 }
  private _layers: readonly Gdk.Texture[] = []

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgSmallPicture' }, SmallPicture)
  }

  setLayers(picture: Picture, below: Picture | null): void {
    this._size = picture
    this._layers = [...(below ? [below] : []), picture].map(textureOf)
    this.queue_resize()
    this.queue_draw()
  }

  vfunc_measure(orientation: Gtk.Orientation): [number, number, number, number] {
    const { width, height } = this._size
    const size = orientation === Gtk.Orientation.VERTICAL ? HEIGHT : Math.round((HEIGHT * width) / height)
    return [size, size, -1, -1]
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    const area = rect(0, 0, this.get_width(), this.get_height())
    for (const layer of this._layers) snapshot.append_scaled_texture(layer, Gsk.ScalingFilter.NEAREST, area)
  }
}

export interface PictureRowSignals extends Adw.Bin.SignalSignatures {
  /** Somebody goes to the picture at this place of the row. */
  chosen: (at: number) => void
}

/** The pictures one draws together, each small and with its name. The one on the page is marked. */
export class PictureRow extends Adw.Bin {
  private readonly _group = new Adw.ToggleGroup({ homogeneous: true, cssClasses: ['drawing-pictures'] })
  private _small: readonly SmallPicture[] = []
  private _names: readonly string[] = []
  private _isNamesOnly = false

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
    signalsOf(this).connect(this._group, 'notify::active', () => this.emit('chosen', this._group.get_active()))
  }

  get namesOnly(): boolean {
    return this._isNamesOnly ?? false
  }

  set namesOnly(isNamesOnly: boolean) {
    if (this._isNamesOnly === isNamesOnly) return
    this._isNamesOnly = isNamesOnly
    for (const small of this._small) small.set_visible(!isNamesOnly)
    this.notify('names-only')
  }

  setNames(names: readonly string[]): void {
    this._names = names
    this._small = names.map(() => new SmallPicture({ visible: !this._isNamesOnly }))
    names.forEach((name, at) => {
      const box = new Gtk.Box({ spacing: 6, halign: Gtk.Align.CENTER, heightRequest: FINGERTIP })
      box.append(this._small[at])
      box.append(new Gtk.Label({ label: name, ellipsize: Pango.EllipsizeMode.END }))
      this._group.add(new Adw.Toggle({ child: box, tooltip: name }))
    })
  }

  nameAt(at: number): string {
    return this._names[at] ?? ''
  }

  setPicture(at: number, picture: Picture, below: Picture | null): void {
    this._small[at]?.setLayers(picture, below)
  }

  setActive(at: number): void {
    this._group.set_active(at)
  }
}

GObject.type_ensure(PictureRow.$gtype)
