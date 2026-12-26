import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'

/**
 * Whether widgets can be built here, for every probe in the process: the only
 * place that asks.
 *
 * It asks for the display and does not trust `Gtk.init_check`: that one answers
 * `true` on a second call even when the first found none, and a widget built
 * then takes the whole process down without a word.
 */
export function hasDisplay(): boolean {
  if (!Gtk.init_check() || !Gdk.Display.get_default()) return false
  // Otherwise a template of libadwaita works only after another suite has started it.
  Adw.init()
  return true
}
