import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

/** The game system `id` is switched off: why nothing happens, and the way back. */
export function systemOffRow(id: string): Adw.ActionRow {
  const row = new Adw.ActionRow({ title: _('Switched off in Game › Rules'), titleLines: 0, useMarkup: false })
  row.add_prefix(new Gtk.Image({ iconName: 'dialog-warning-symbolic', cssClasses: ['warning'] }))
  const button = new Gtk.Button({ label: _('Turn on'), valign: Gtk.Align.CENTER })
  button.set_action_name('win.enable-game-system')
  button.set_action_target_value(GLib.Variant.new_string(id))
  row.add_suffix(button)
  return row
}
