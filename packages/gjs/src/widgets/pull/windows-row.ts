import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { Picture } from '@pixelrpg/drawing'
import { gettext as _ } from 'gettext'

import { HouseCard, headingOf } from './house-card.ts'

/** The house pulled wider, once with its wall alone and once with its windows, and which of the two it does. */
export interface WindowsOnPage {
  readonly without: Picture
  readonly withThem: Picture
  readonly comeAgain: boolean
}

const PICTURE_PX = 112

interface WindowsRowSignals extends Gtk.Box.SignalSignatures {
  'windows-tapped': (comeAgain: boolean) => void
}

/** Asks with two pictures whether the windows come again as a house gets wider. */
export class WindowsRow extends Gtk.Box {
  private readonly _no = this._card(_('No'), false)
  private readonly _yes = this._card(_('Yes'), true)

  static {
    GObject.registerClass(
      { GTypeName: 'PixelRpgWindowsRow', Signals: { 'windows-tapped': { param_types: [GObject.TYPE_BOOLEAN] } } },
      WindowsRow,
    )
  }

  declare connect: GObject.SignalMethods<this, WindowsRowSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, WindowsRowSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, WindowsRowSignals>['emit']

  constructor(params: Partial<Gtk.Box.ConstructorProps> = {}) {
    super({ orientation: Gtk.Orientation.VERTICAL, spacing: 8, ...params })
    const both = new Gtk.Box({ spacing: 6, homogeneous: true })
    for (const { button } of [this._no, this._yes]) both.append(button)
    this.append(headingOf(_('Do the windows come more often, too?'), 'heading'))
    this.append(both)
  }

  private _card(name: string, comeAgain: boolean): HouseCard {
    const tapped = () => this.emit('windows-tapped', comeAgain)
    return new HouseCard(name, new Gtk.ToggleButton(), tapped, { side: PICTURE_PX, hasWords: true })
  }

  setWindows(windows: WindowsOnPage | null): void {
    this.set_visible(windows !== null)
    if (!windows) return
    this._no.show(windows.without, !windows.comeAgain)
    this._yes.show(windows.withThem, windows.comeAgain)
  }
}
