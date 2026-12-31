import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import { signalsOf } from '../../utils/discard.ts'
import { BUTTON_SPACE, type Spot } from './beside-frame.ts'
import { FINGERTIP } from './pixel-canvas.geometry.ts'

/**
 * What one can do with the part in the hand, beside its frame. It lies over the
 * whole canvas, for Tab goes from place to place on the screen: two buttons alone
 * would come before the canvas or after it, as the frame lies.
 */
export class PartButtons extends Gtk.Box {
  static {
    GObject.registerClass({ GTypeName: 'PixelRpgPartButtons' }, PartButtons)
  }

  private _spot: Spot | null = null
  private _tick = 0
  private readonly _row = new Gtk.Box({
    halign: Gtk.Align.START,
    valign: Gtk.Align.START,
    spacing: BUTTON_SPACE,
  })
  /** Whose tick it is. */
  private _over: Gtk.Widget | null = null

  constructor(params: Partial<Gtk.Box.ConstructorProps> = {}) {
    super({ visible: false, ...params })
    this.append(this._row)
    this._row.append(buttonOf('edit-copy-symbolic', _('Once more'), 'picture.copy-part'))
    this._row.append(buttonOf('tool-erase-symbolic', _('Clear'), 'picture.clear-part'))
    signalsOf(this).onEnd(() => this._stop())
  }

  /** Only the buttons are there to touch, the rest is the canvas'. */
  vfunc_contains(): boolean {
    return false
  }

  /** Stand there; `null` for not at all. `over` is what they lie on. */
  standAt(spot: Spot | null, over: Gtk.Widget): void {
    this._spot = spot
    if (!spot) {
      this._stop()
      this.set_visible(false)
      return
    }
    // The canvas may say it while the page is being laid out, and nothing can change its place then.
    this._tick ||= over.add_tick_callback(() => {
      this._tick = 0
      this._over = null
      this._place()
      return false
    })
    this._over = over
  }

  private _stop(): void {
    if (this._tick) this._over?.remove_tick_callback(this._tick)
    this._tick = 0
    this._over = null
  }

  private _place(): void {
    if (!this._spot) return
    const { x, y, isColumn } = this._spot
    this._row.set_orientation(isColumn ? Gtk.Orientation.VERTICAL : Gtk.Orientation.HORIZONTAL)
    this._row.set_margin_start(x)
    this._row.set_margin_top(y)
    this.set_visible(true)
  }
}

GObject.type_ensure(PartButtons.$gtype)

function buttonOf(iconName: string, name: string, actionName: string): Gtk.Button {
  const button = new Gtk.Button({
    iconName,
    tooltipText: name,
    actionName,
    widthRequest: FINGERTIP,
    heightRequest: FINGERTIP,
    cssClasses: ['osd', 'circular'],
  })
  button.update_property([Gtk.AccessibleProperty.LABEL], [name])
  return button
}
