/** The widget half of `text-row.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { TextRow } from './text-row.ts'

export { hasDisplay } from '../editor/pixel-probe.ts'

interface Rows {
  isInTwoRows: boolean
  isHigher: boolean
  /** The pencil at its end is as far from the top as from the bottom. */
  isPencilInTheMiddle: boolean
}

/** Whether a row of `width` pixels shows `words` in two rows, and how much higher that makes it. Needs no frame. */
export function twoRows(words: string, width: number): Rows {
  const row = new TextRow({ title: 'Line' })
  const height = () => row.measure(Gtk.Orientation.VERTICAL, width)[1]
  const before = height()
  row.allocate(width, before, -1, null)
  // Its width is known now, as when somebody goes on to the next person.
  row.set_text(words)
  const context = GLib.MainContext.default()
  for (let i = 0; i < 50 && context.iteration(false); i++);
  const now = height()
  row.allocate(width, now, -1, null)
  const [, pencil] = classed(row, 'edit-icon')?.compute_bounds(row) ?? [false, null]
  const middle = (pencil?.get_y() ?? 0) + (pencil?.get_height() ?? 0) / 2
  return {
    isInTwoRows: row.isInTwoRows,
    isHigher: now > before,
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
