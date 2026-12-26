import GLib from '@girs/glib-2.0'
import type Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'

import { signalsOf } from './discard.ts'

/**
 * Give the keyboard back to `opener` once `popover` closes. A menu that several rows
 * share hangs on what is around them, and GTK would begin there from the top.
 */
export function returnFocusTo(opener: Gtk.Widget, popover: Gtk.Popover): void {
  signalsOf(opener).connectUntil(popover, 'closed', () => {
    // After the entry that was chosen: it may open a dialog or take the row away.
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      const window = opener.get_root() as unknown as Partial<Adw.ApplicationWindow> | null
      if (opener.get_mapped() && !window?.get_visible_dialog?.()) opener.grab_focus()
      return GLib.SOURCE_REMOVE
    })
    return true
  })
}
