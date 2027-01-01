/** Dragging a row by its handle as a test does it, loaded lazily so the node test bundle never sees `gi://`. */

import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'

function controllerOf<T extends Gtk.EventController>(widget: Gtk.Widget, is: (one: unknown) => one is T): T | null {
  const controllers = widget.observe_controllers()
  for (let at = 0; at < controllers.get_n_items(); at++) {
    const one = controllers.get_item(at)
    if (is(one)) return one
  }
  return null
}

function handleIn(widget: Gtk.Widget): Gtk.Widget | null {
  if (widget instanceof Gtk.Image && widget.iconName === 'list-drag-handle-symbolic') return widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const found = handleIn(child)
    if (found) return found
  }
  return null
}

const targetOf = (row: Gtk.Widget) => {
  const target = controllerOf(row, (one): one is Gtk.DropTarget => one instanceof Gtk.DropTarget)
  if (!target) throw new Error('Nothing can be let go over this row')
  return target
}

export function takeRow(row: Gtk.Widget): void {
  const handle = handleIn(row)
  const source = handle && controllerOf(handle, (one): one is Gtk.DragSource => one instanceof Gtk.DragSource)
  if (!source) throw new Error('The row has no handle')
  source.emit('prepare', 0, 0)
}

/** At which edge of `row` the dragged one is shown to land while it is over it. */
export function landsAt(row: Gtk.Widget): 'above' | 'below' | 'nowhere' {
  const target = targetOf(row)
  target.emit('enter', 1, 1)
  const [above, below] = [row.has_css_class('row-lands-above'), row.has_css_class('row-lands-below')]
  target.emit('leave')
  if (above === below) return 'nowhere'
  return above ? 'above' : 'below'
}

/** Whether `row` took what was let go over it. */
export function letGoOver(row: Gtk.Widget): boolean {
  const value = new GObject.Value()
  value.init(GObject.TYPE_INT)
  value.set_int(0)
  return Boolean(targetOf(row).emit('drop', value, 0, 0))
}
