import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'

/**
 * Whether widgets can be built here, for every probe in the process.
 *
 * Ask for the display, not `Gtk.init_check`: that one answers `true` on a
 * second call even when the first found none, and a widget built then
 * takes the whole run down.
 */
export function hasDisplay(): boolean {
  if (!Gtk.init_check() || !Gdk.Display.get_default()) return false
  Adw.init()
  return true
}
