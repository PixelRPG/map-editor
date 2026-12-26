import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'

/** Give `row` a second line for its words. `Adw.ButtonRow` ends them in "…", with large letters on every phone. */
export function wholeTitle<Row extends Adw.ButtonRow>(row: Row): Row {
  const label = labelBelow(row)
  label?.set_ellipsize(Pango.EllipsizeMode.NONE)
  label?.set_wrap(true)
  label?.set_justify(Gtk.Justification.CENTER)
  return row
}

function labelBelow(widget: Gtk.Widget): Gtk.Label | null {
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const label = child instanceof Gtk.Label ? child : labelBelow(child)
    if (label) return label
  }
  return null
}
