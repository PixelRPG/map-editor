import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'
import { FRIENDS } from './friend.model.ts'

/** Friends are switched off: why nobody comes along, and the way back. */
export function friendsOffRow(): Adw.ActionRow {
  const row = new Adw.ActionRow({ title: _('Switched off in Game › Rules'), titleLines: 0, useMarkup: false })
  row.add_prefix(new Gtk.Image({ iconName: 'dialog-warning-symbolic', cssClasses: ['warning'] }))
  const button = new Gtk.Button({ label: _('Turn on'), valign: Gtk.Align.CENTER })
  button.set_action_name('win.enable-game-system')
  button.set_action_target_value(GLib.Variant.new_string(FRIENDS))
  row.add_suffix(button)
  return row
}
