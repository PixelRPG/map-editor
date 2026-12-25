import type GObject from '@girs/gobject-2.0'
import type Gtk from '@girs/gtk-4.0'

/**
 * End the gestures and other event controllers of a widget that is thrown away.
 *
 * A handler that uses the widget its gesture sits on closes a ring through GTK
 * that the garbage collector of GJS cannot see: the widget holds the gesture,
 * the gesture its handler, the handler the widget. Taking the widget out of the
 * window does not open it, so each one stayed for good.
 */
export function releaseGestures(widget: Gtk.Widget): void {
  const controllers = widget.observe_controllers()
  for (let i = controllers.get_n_items() - 1; i >= 0; i--) {
    ;(controllers.get_item(i) as GObject.Object | null)?.run_dispose()
  }
}
