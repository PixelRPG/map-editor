/** The widget half of `text-row.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { TextRow } from './text-row.ts'

export { hasDisplay } from '../editor/pixel-probe.ts'

interface Rows {
  /** One, or as many as the row has grown for; a few pixels are its edges. */
  rows: number
  /** The pencil at its end is as far from the top as from the bottom. */
  isPencilInTheMiddle: boolean
}

/** In how many rows a row of `width` pixels shows `words`. Needs no frame. */
export function rowsOf(words: string, width: number, mostRows?: number): Rows {
  const row = new TextRow({ title: 'Line' })
  if (mostRows) row.mostRows = mostRows
  const height = () => row.measure(Gtk.Orientation.VERTICAL, width)[1]
  const before = height()
  row.allocate(width, before, -1, null)
  // Its width is known now, as when somebody goes on to the next person.
  row.set_text(words)
  const context = GLib.MainContext.default()
  for (let i = 0; i < 50 && context.iteration(false); i++);
  const now = height()
  const letters = row.create_pango_layout(words).get_pixel_size()[1]
  row.allocate(width, now, -1, null)
  const [, pencil] = classed(row, 'edit-icon')?.compute_bounds(row) ?? [false, null]
  const middle = (pencil?.get_y() ?? 0) + (pencil?.get_height() ?? 0) / 2
  return {
    rows: row.isInRows ? 1 + Math.round((now - before) / letters) : 1,
    isPencilInTheMiddle: Math.abs(middle - row.get_height() / 2) <= 1,
  }
}

function classed(root: Gtk.Widget, name: string): Gtk.Widget | null {
  if (root.has_css_class(name)) return root
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    const found = classed(child, name)
    if (found) return found
  }
  return null
}
