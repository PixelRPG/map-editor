/** The widget half of `things-palette.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'

import { BrushPage } from './brush-page.ts'

/** The Things page with a sign and a house that look the same. */
export function thingsPage() {
  Adw.init()
  const page = new BrushPage()
  const { _object_name: name, _object_palette: palette } = page
  page.setObjectBrushes([
    { id: 'sign', name: 'Sign', paintable: null, color: 'brown' },
    { id: 'house', name: 'House', paintable: null, color: 'brown' },
  ])
  const flow = palette.get_first_child() as Gtk.FlowBox
  // The page listens to its palette while it is shown.
  const window = new Adw.Window({ content: page })
  window.present()
  return {
    page,
    says: () => name.label,
    isShown: () => name.visible,
    hover: (index: number) => flow.get_child_at_index(index)?.get_tooltip_text(),
    below: (index: number) => {
      const caption = flow.get_child_at_index(index)?.get_child()?.get_last_child()
      return caption instanceof Gtk.Label ? caption.label : null
    },
    /** The least width of one cell, which decides how many stand in a row. */
    cellWidth: () => flow.get_child_at_index(0)?.measure(Gtk.Orientation.HORIZONTAL, -1)[1] ?? 0,
    tap: (index: number) => palette.emit('tile-selected', index),
    close: () => window.destroy(),
  }
}
