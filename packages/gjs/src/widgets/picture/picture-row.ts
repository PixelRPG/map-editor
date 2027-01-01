import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import type { Picture } from '@pixelrpg/drawing'
import { gettext as _ } from 'gettext'

import { discardToggles, signalsOf } from '../../utils/discard.ts'
import { onMenuKey } from '../../utils/row-keys.ts'
import { FINGERTIP } from './pixel-canvas.geometry.ts'
import { SmallPicture, type TileCount } from './small-picture.ts'

export interface PictureRowSignals extends Adw.Bin.SignalSignatures {
  /** Somebody goes to the picture at this place of the row. */
  chosen: (at: number) => void
  /** One more tap on the one that is on the page, or what asks for a menu on any of them. */
  again: (at: number) => void
}

/** The pictures one draws together, each small and with its name. The one on the page is marked. */
export class PictureRow extends Adw.Bin {
  private readonly _group = new Adw.ToggleGroup({ homogeneous: true, cssClasses: ['drawing-pictures'] })
  private _small: readonly SmallPicture[] = []
  private _isNamesOnly = false
  private _isPicturesOnly = false
  private _isOfSizes = false
  private _isFilling = false
  private _side: number | null = null
  private _words: readonly Gtk.Label[] = []

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgPictureRow',
        Properties: {
          // Where every pixel of width belongs to the picture itself.
          'names-only': GObject.ParamSpec.boolean('names-only', null, null, GObject.ParamFlags.READWRITE, false),
        },
        Signals: { chosen: { param_types: [GObject.TYPE_INT] }, again: { param_types: [GObject.TYPE_INT] } },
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
    this._listenForMore()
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

  /** As large as this at its longest side is each of them, instead of as high as the row. */
  set side(side: number) {
    this._side = side
    for (const small of this._small) small.setSide(side)
  }

  /** With even less between them. */
  set isMany(isMany: boolean) {
    if (isMany) this._group.add_css_class('many')
    else this._group.remove_css_class('many')
  }

  /** What a screen reader says of the whole row. */
  set label(label: string) {
    this._group.update_property([Gtk.AccessibleProperty.LABEL], [label])
  }

  /** Those with `tiles` are the same picture in several sizes: the drawing says more than a name would. */
  setPictures(pictures: readonly { readonly name: string; readonly tiles?: TileCount }[]): void {
    this._isFilling = true
    discardToggles(this._group)
    this._isOfSizes = pictures.some(({ tiles }) => tiles)
    this._moveTogether()
    if (this._isOfSizes) {
      // Translators: a screen reader says it of the choice between a picture of one tile and of several.
      this._group.update_property([Gtk.AccessibleProperty.LABEL], [_('How large the picture is')])
      this._group.set_halign(Gtk.Align.CENTER)
    }
    this._small = pictures.map(({ tiles }) => new SmallPicture(tiles, { visible: !this._isNamesOnly || !!tiles }))
    if (this._side) this.side = this._side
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

  /** A dot in each of these colours at the picture: who else is there. */
  setMarks(at: number, colours: readonly string[]): void {
    this._small[at]?.setMarks(colours)
  }

  setActive(at: number): void {
    this._group.set_active(at)
  }

  /** The button of one of them, for what belongs beside it. */
  buttonAt(at: number): Gtk.Widget | null {
    return this._group.get_toggle(at)?.get_child()?.get_parent() ?? null
  }

  /** A group of toggles says nothing of a press on the one that is active already. */
  private _listenForMore(): void {
    const signals = signalsOf(this)
    const press = new Gtk.GestureClick({ propagationPhase: Gtk.PropagationPhase.CAPTURE, button: 0 })
    let at = -1
    signals.connect(press, 'pressed', (_p: Gtk.GestureClick, _times: number, x: number, y: number) => {
      at = this._small.findIndex((_one, i) => isIn(this._group, this.buttonAt(i), x, y))
      const isForMenu = press.get_current_event()?.triggers_context_menu() ?? false
      if (at >= 0 && (isForMenu || at === this._group.get_active())) press.set_state(Gtk.EventSequenceState.CLAIMED)
      else at = -1
    })
    signals.connect(press, 'released', () => {
      if (at >= 0) this.emit('again', at)
    })
    this._group.add_controller(press)
    const keys = new Gtk.EventControllerKey({ propagationPhase: Gtk.PropagationPhase.CAPTURE })
    signals.connect(keys, 'key-pressed', (_k: unknown, key: number) => {
      const isPress = key === Gdk.KEY_Return || key === Gdk.KEY_KP_Enter || key === Gdk.KEY_space
      // On another one the keys choose it first, as a tap does.
      if (!isPress || this._inFocus !== this._group.get_active()) return false
      this.emit('again', this._inFocus)
      return true
    })
    this._group.add_controller(keys)
    onMenuKey(this._group, () => this.emit('again', this._inFocus))
  }

  /** The arrows go from one to the next without choosing it. */
  private get _inFocus(): number {
    return this._small.findIndex((_one, at) => this.buttonAt(at)?.is_focus())
  }
}

function isIn(group: Gtk.Widget, button: Gtk.Widget | null, x: number, y: number): boolean {
  const [isKnown, area] = button?.compute_bounds(group) ?? [false, null]
  if (!isKnown || !area) return false
  return (
    x >= area.get_x() &&
    y >= area.get_y() &&
    x < area.get_x() + area.get_width() &&
    y < area.get_y() + area.get_height()
  )
}

GObject.type_ensure(PictureRow.$gtype)
