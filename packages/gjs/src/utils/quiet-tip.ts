import GObject from '@girs/gobject-2.0'
import type Gtk from '@girs/gtk-4.0'

/** No tip on `button` while its menu is open: it would lie on the first entry. In a `.blp`: `has-tooltip: bind button.active inverted`. */
export function quietTip<T extends Gtk.MenuButton>(button: T): T {
  button.bind_property(
    'active',
    button,
    'has-tooltip',
    GObject.BindingFlags.SYNC_CREATE | GObject.BindingFlags.INVERT_BOOLEAN,
  )
  return button
}
