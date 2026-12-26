import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

/**
 * The back and the "Find" of a page that covers its list on a phone. The header's
 * own back only slides to the list; `win.back` is the one every other back takes,
 * and it knows where somebody searched. And the "Find" of the shell is on the list,
 * which one does not see from here.
 */
export class CoveringPageButtons {
  private readonly _back = new Gtk.Button({
    iconName: 'go-previous-symbolic',
    tooltipText: _('Back'),
    actionName: 'win.back',
  })
  private readonly _find = new Gtk.Button({
    iconName: 'system-search-symbolic',
    tooltipText: _('Find in the game'),
    actionName: 'win.find',
  })

  constructor(header: Adw.HeaderBar) {
    header.set_show_back_button(false)
    header.pack_start(this._back)
    header.pack_end(this._find)
    this.setCovering(false)
  }

  /** Whether the page covers its list, or stands beside it. */
  setCovering(isCovering: boolean): void {
    this._back.set_visible(isCovering)
    this._find.set_visible(isCovering)
  }
}
