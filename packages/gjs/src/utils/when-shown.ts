import GLib from '@girs/glib-2.0'
import type Gtk from '@girs/gtk-4.0'

/** Run `then` once `widget` and what is in it are on screen: a parent is mapped before its children. */
export function whenShown(widget: Gtk.Widget, then: () => void): void {
  const later = () =>
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      then()
      return GLib.SOURCE_REMOVE
    })
  if (widget.get_mapped()) {
    later()
    return
  }
  const mapped = widget.connect('map', () => {
    widget.disconnect(mapped)
    later()
  })
}
