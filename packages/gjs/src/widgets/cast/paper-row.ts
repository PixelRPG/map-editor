import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import { signalsOf } from '../../utils/discard.ts'
import { SheetView } from './sheet-view.ts'

const VIEW_WIDTH = 44
const VIEW_HEIGHT = 56

export interface PaperRowSignals extends Adw.ActionRow.SignalSignatures {
  answered: (goes: boolean) => void
}

/** "Take the paper away", with the picture before and after on a meadow: white on a white page shows nothing. */
export class PaperRow extends Adw.ActionRow {
  private readonly _before = groundView()
  private readonly _after = groundView()
  private readonly _switch = new Gtk.Switch({ valign: Gtk.Align.CENTER })
  private _syncing = false

  static {
    GObject.registerClass(
      { GTypeName: 'PixelRpgPaperRow', Signals: { answered: { param_types: [GObject.TYPE_BOOLEAN] } } },
      PaperRow,
    )
  }

  declare connect: GObject.SignalMethods<this, PaperRowSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, PaperRowSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, PaperRowSignals>['emit']

  constructor(params: Partial<Adw.ActionRow.ConstructorProps> = {}) {
    super({ title: _('Take the paper away'), ...params })
    const views = new Gtk.Box({ spacing: 4, valign: Gtk.Align.CENTER, margin_top: 6, margin_bottom: 6 })
    views.append(this._before)
    views.append(new Gtk.Image({ icon_name: 'go-next-symbolic', accessible_role: Gtk.AccessibleRole.PRESENTATION }))
    views.append(this._after)
    this.add_prefix(views)
    this.add_suffix(this._switch)
    this.set_activatable_widget(this._switch)
    signalsOf(this).connect(this._switch, 'notify::active', () => {
      if (!this._syncing) this.emit('answered', this._switch.get_active())
    })
  }

  /** Whether the paper goes. Setting it does not count as an answer. */
  get goes(): boolean {
    return this._switch.get_active()
  }

  set goes(value: boolean) {
    this._syncing = true
    this._switch.set_active(value)
    this._syncing = false
  }

  setPictures(before: Gdk.Texture, after: Gdk.Texture): void {
    this._before.setPicture(before, null, null)
    this._after.setPicture(after, null, null)
  }
}

function groundView(): SheetView {
  const view = new SheetView({
    width_request: VIEW_WIDTH,
    height_request: VIEW_HEIGHT,
    css_classes: ['paper-ground'],
    overflow: Gtk.Overflow.HIDDEN,
  })
  view.setLimits(VIEW_HEIGHT)
  return view
}

GObject.type_ensure(PaperRow.$gtype)
