import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { CreditEntry } from '@pixelrpg/engine'
import { signalsOf } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { safeCreditUrl } from '../../services/credits-edit.ts'
import { CREDIT_ROLE_LABELS } from './credit-dialog.ts'
import type { KeptRow } from './kept-rows.ts'

/** One entry of the credits, with a button for its web page; a tap opens its form. */
export class CreditRow implements KeptRow<CreditEntry> {
  // Names and licences are user data (or a peer's): never markup.
  readonly widget = new Adw.ActionRow({ useMarkup: false, activatable: true, titleLines: 2 })
  private readonly _link = new Gtk.Button({
    iconName: 'adw-external-link-symbolic',
    valign: Gtk.Align.CENTER,
    tooltipText: _('Open web page'),
    cssClasses: ['flat'],
  })
  private _entry: CreditEntry

  constructor(entry: CreditEntry, onEdit: (entry: CreditEntry) => void) {
    this._entry = entry
    this._link.update_property([Gtk.AccessibleProperty.LABEL], [_('Open web page')])
    signalsOf(this.widget).connect(this._link, 'clicked', () => {
      const url = safeCreditUrl(this._entry.url)
      if (url) new Gtk.UriLauncher({ uri: url }).launch(this.widget.get_root() as Gtk.Window | null, null, null)
    })
    this.widget.add_suffix(this._link)
    this.widget.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic' }))
    this.widget.connect('activated', () => onEdit(this._entry))
    this.show(entry)
  }

  show(entry: CreditEntry): void {
    this._entry = entry
    this.widget.set_title(entry.name)
    this.widget.set_subtitle([CREDIT_ROLE_LABELS[entry.role](), entry.license].filter(Boolean).join(' · '))
    // Only an http(s) url gets a link, whoever wrote it.
    this._link.set_visible(!!safeCreditUrl(entry.url))
  }
}
