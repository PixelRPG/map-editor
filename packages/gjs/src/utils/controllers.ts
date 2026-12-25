import type Gtk from '@girs/gtk-4.0'

/** The controllers of one kind on `widget`, also those GTK put there itself. */
export function controllersOf<T extends Gtk.EventController>(
  widget: Gtk.Widget,
  type: abstract new (...args: never[]) => T,
): T[] {
  const list = widget.observe_controllers()
  const found: T[] = []
  for (let i = 0; i < list.get_n_items(); i++) {
    const controller = list.get_item(i)
    if (controller instanceof type) found.push(controller)
  }
  return found
}
