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

/** Give the line below the title of a page a second one. `Adw.WindowTitle` ends it in "…", on a phone soon. */
export function wholeSubtitle(title: Adw.WindowTitle): void {
  const label = labelBelow(title, 'subtitle')
  label?.set_wrap(true)
  label?.set_lines(2)
  label?.set_justify(Gtk.Justification.CENTER)
}

function labelBelow(widget: Gtk.Widget, style?: string): Gtk.Label | null {
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const isIt = child instanceof Gtk.Label && (!style || child.has_css_class(style))
    const label = isIt ? (child as Gtk.Label) : labelBelow(child, style)
    if (label) return label
  }
  return null
}
